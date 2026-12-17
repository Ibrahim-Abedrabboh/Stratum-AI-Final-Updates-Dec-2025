"""CRM sync and write-back sweeps find connections per tenant under RLS."""

import uuid
from unittest.mock import MagicMock, patch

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
def crm(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('CRM', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"crm-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        conn_id = s.execute(
            text(
                "INSERT INTO crm_connections (tenant_id, provider, status) "
                "VALUES (:t, 'hubspot', 'connected') RETURNING id"
            ),
            {"t": tenant_id},
        ).scalar_one()
        config_id = s.execute(
            text(
                "INSERT INTO crm_writeback_configs (tenant_id, connection_id, enabled, "
                "auto_sync_enabled) VALUES (:t, :c, true, true) RETURNING id"
            ),
            {"t": tenant_id, "c": conn_id},
        ).scalar_one()
        s.commit()
    yield {"tenant_id": tenant_id, "config_id": config_id}
    with Session(sync_engine) as s:
        s.execute(
            text("DELETE FROM crm_writeback_configs WHERE id = :i"), {"i": config_id}
        )
        s.execute(text("DELETE FROM crm_connections WHERE id = :i"), {"i": conn_id})
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_sync_all_dispatches_each_connection(crm):
    from app.workers import crm_sync_tasks as mod

    delay = MagicMock()
    with patch.object(mod.sync_hubspot_data, "delay", delay):
        mod.sync_all_crm_connections.apply().get()
    delay.assert_any_call(crm["tenant_id"], full_sync=False)


def test_scheduled_writebacks_dispatch_and_reschedule(sync_engine, crm):
    from app.workers import crm_sync_tasks as mod

    delay = MagicMock()
    with patch.object(mod.writeback_hubspot_attribution, "delay", delay):
        mod.run_scheduled_writebacks.apply().get()
    assert any(c.args[:1] == (crm["tenant_id"],) for c in delay.call_args_list)
    with Session(sync_engine) as s:
        next_sync = s.execute(
            text("SELECT next_sync_at FROM crm_writeback_configs WHERE id = :i"),
            {"i": crm["config_id"]},
        ).scalar_one()
    assert next_sync is not None
