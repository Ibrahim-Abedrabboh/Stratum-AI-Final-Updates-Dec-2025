"""The pipeline health check sees every tenant's campaigns under RLS."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def failing_campaign(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Pipe', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"pipe-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        campaign_id = s.execute(
            text(
                "INSERT INTO campaigns (tenant_id, platform, external_id, account_id, "
                "name, status, last_synced_at, sync_error, created_at, updated_at) "
                "VALUES (:t, 'meta', :ext, 'act_1', 'Stale', 'active', :old, "
                "'token expired', now(), now()) RETURNING id"
            ),
            {
                "t": tenant_id,
                "ext": uuid.uuid4().hex,
                "old": datetime.now(UTC) - timedelta(hours=5),
            },
        ).scalar_one()
        s.commit()
    yield campaign_id
    with Session(sync_engine) as s:
        s.execute(text("DELETE FROM campaigns WHERE id = :i"), {"i": campaign_id})
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_sync_errors_are_reported_from_every_tenant(failing_campaign):
    from app.workers.tasks import monitoring as mod

    result = mod.check_pipeline_health.apply().get()
    errors = [i for i in result["issues"] if i["type"] == "sync_errors"]
    assert errors and failing_campaign in [e["id"] for e in errors[0]["errors"]]
