"""The rule-evaluation sweep finds active rules in every tenant under RLS."""

import uuid
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def active_rule(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Rules', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"rules-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        rule_id = s.execute(
            text(
                "INSERT INTO rules (tenant_id, name, status, condition_field, "
                "condition_operator, condition_value, action_type, created_at, "
                "updated_at) VALUES (:t, 'Low ROAS', 'active', 'roas', 'less_than', "
                "'1', 'send_alert', now(), now()) RETURNING id"
            ),
            {"t": tenant_id},
        ).scalar_one()
        s.commit()
    yield {"tenant_id": tenant_id, "rule_id": rule_id}
    with Session(sync_engine) as s:
        s.execute(text("DELETE FROM rules WHERE id = :i"), {"i": rule_id})
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_sweep_queues_each_active_rule(active_rule):
    from app.workers.tasks import rules as mod

    delay = MagicMock()
    with patch.object(mod.evaluate_rules, "delay", delay):
        mod.evaluate_all_rules.apply().get()

    delay.assert_any_call(active_rule["tenant_id"], active_rule["rule_id"])
