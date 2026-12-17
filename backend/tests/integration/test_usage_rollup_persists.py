"""The daily usage rollup is saved to the tenant's settings.

B-052: the task mutated ``tenant.settings`` (plain JSONB, no mutation
tracking) in place, so for any tenant that already had settings the rollup
was computed and silently thrown away.
"""

import json
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def tenant_with_settings(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, settings, created_at, updated_at) "
                "VALUES ('Usage', :slug, CAST(:settings AS jsonb), now(), now()) "
                "RETURNING id"
            ),
            {
                "slug": f"usage-{uuid.uuid4().hex[:8]}",
                "settings": json.dumps({"theme": "dark"}),
            },
        ).scalar_one()
        s.commit()
    yield tenant_id
    with Session(sync_engine) as s:
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_usage_rollup_is_saved_and_keeps_existing_settings(
    sync_engine, tenant_with_settings
):
    from app.workers.tasks.billing import calculate_usage_rollup

    calculate_usage_rollup.apply().get()

    with Session(sync_engine) as s:
        settings = s.execute(
            text("SELECT settings FROM tenants WHERE id = :t"),
            {"t": tenant_with_settings},
        ).scalar_one()
    assert settings["theme"] == "dark"
    assert settings["last_usage_rollup"]["tenant_id"] == tenant_with_settings
