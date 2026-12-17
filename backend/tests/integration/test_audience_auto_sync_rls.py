"""The audience auto-sync sweep finds due audiences per tenant under RLS."""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture(autouse=True)
def _dispose_task_loop_connections():
    """The task runs via asyncio.run() on the app's global async engine; drop
    the connections it pooled under that finished loop so later tests on the
    session loop do not pick them up ("attached to a different loop")."""
    yield
    from app.db.session import async_engine

    async_engine.sync_engine.dispose(close=False)


@pytest.fixture
def due_audience(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Aud', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"aud-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        segment_id = s.execute(
            text(
                "INSERT INTO cdp_segments (id, tenant_id, name) "
                "VALUES (gen_random_uuid(), :t, 'VIPs') RETURNING id"
            ),
            {"t": tenant_id},
        ).scalar_one()
        audience_id = s.execute(
            text(
                "INSERT INTO platform_audiences (id, tenant_id, segment_id, platform, "
                "platform_audience_name, ad_account_id, auto_sync, is_active, "
                "next_sync_at) VALUES (gen_random_uuid(), :t, :seg, 'meta', 'VIPs', "
                "'act_1', true, true, :due) RETURNING id"
            ),
            {
                "t": tenant_id,
                "seg": segment_id,
                "due": datetime.now(UTC) - timedelta(minutes=5),
            },
        ).scalar_one()
        s.commit()
    yield {"tenant_id": tenant_id, "audience_id": audience_id}
    with Session(sync_engine) as s:
        s.execute(
            text("DELETE FROM platform_audiences WHERE id = :i"), {"i": audience_id}
        )
        s.execute(text("DELETE FROM cdp_segments WHERE id = :i"), {"i": segment_id})
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_sweep_syncs_due_audiences(due_audience):
    from app.services.cdp.audience_sync.service import AudienceSyncService
    from app.tasks import audience_auto_sync as mod

    sync = AsyncMock()
    with patch.object(AudienceSyncService, "sync_platform_audience", sync):
        result = mod.audience_auto_sync.apply().get()

    assert result["synced"] >= 1, result
    assert due_audience["audience_id"] in [c.args[0] for c in sync.call_args_list]
