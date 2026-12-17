"""The drip beat sweep claims due enrollments in every tenant under RLS.

The task opens its own session and has no tenant in context. Under row-level
security (STRATUM_TEST_RLS=1, as in CI) it must walk tenants and scope to
each one, or no drip step is ever sent.
"""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def due_enrollment(sync_engine):
    ids = {k: f"{k}-{uuid.uuid4().hex[:10]}" for k in ("seq", "ver", "enr")}
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Drip', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"drip-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        s.execute(
            text(
                "INSERT INTO drip_sequences (id, tenant_id, name, trigger_type) "
                "VALUES (:seq, :t, 'W', 'manual')"
            ),
            {"seq": ids["seq"], "t": tenant_id},
        )
        s.execute(
            text(
                "INSERT INTO drip_sequence_versions (id, tenant_id, sequence_id, "
                "version, trigger_type, entry_node_id) "
                "VALUES (:ver, :t, :seq, 1, 'manual', 'n1')"
            ),
            {"ver": ids["ver"], "t": tenant_id, "seq": ids["seq"]},
        )
        s.execute(
            text(
                "INSERT INTO drip_enrollments (id, tenant_id, sequence_id, version_id, "
                "recipient_hash, recipient_email, entry_trigger, status, next_due_at) "
                "VALUES (:enr, :t, :seq, :ver, :h, 'enc', 'manual', 'waiting', :due)"
            ),
            {
                **ids,
                "t": tenant_id,
                "h": uuid.uuid4().hex,
                "due": datetime.now(UTC) - timedelta(minutes=1),
            },
        )
        s.commit()
    yield {"tenant_id": tenant_id, **ids}
    with Session(sync_engine) as s:
        for table, key in (
            ("drip_enrollments", "enr"),
            ("drip_sequence_versions", "ver"),
            ("drip_sequences", "seq"),
        ):
            s.execute(text(f"DELETE FROM {table} WHERE id = :i"), {"i": ids[key]})
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_sweep_claims_and_dispatches_with_the_tenant(sync_engine, due_enrollment):
    from app.workers import drip_tasks as mod

    delay = MagicMock()
    with patch.object(mod.advance_drip_enrollment, "delay", delay):
        result = mod.process_due_drip_steps.apply().get()

    assert result.get("claimed", 0) >= 1, result
    delay.assert_any_call(due_enrollment["enr"], tenant_id=due_enrollment["tenant_id"])
    with Session(sync_engine) as s:
        status = s.execute(
            text("SELECT status FROM drip_enrollments WHERE id = :i"),
            {"i": due_enrollment["enr"]},
        ).scalar_one()
    assert status == "active"
