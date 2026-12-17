"""Ad-account sync and token-refresh sweeps find connections per tenant (RLS)."""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def connection(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Conn', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"conn-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        conn_id = s.execute(
            text(
                "INSERT INTO tenant_platform_connection (id, tenant_id, platform, status, "
                "token_expires_at, created_at, updated_at) VALUES (gen_random_uuid(), "
                ":t, 'meta', 'connected', :exp, now(), now()) RETURNING id"
            ),
            {"t": tenant_id, "exp": datetime.now(UTC) + timedelta(hours=1)},
        ).scalar_one()
        s.commit()
    yield {"tenant_id": tenant_id}
    with Session(sync_engine) as s:
        s.execute(
            text("DELETE FROM tenant_platform_connection WHERE id = :i"), {"i": conn_id}
        )
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_daily_sync_dispatches_each_connection(connection):
    from app.workers import campaign_builder_tasks as mod

    delay = MagicMock()
    with patch.object(mod.sync_ad_accounts, "delay", delay):
        mod.sync_all_ad_accounts.apply().get()
    delay.assert_any_call(connection["tenant_id"], "meta")


def test_token_refresh_dispatches_expiring_connections(connection):
    from app.workers import campaign_builder_tasks as mod

    delay = MagicMock()
    with patch.object(mod.refresh_tokens, "delay", delay):
        mod.refresh_expiring_tokens.apply().get()
    delay.assert_any_call(connection["tenant_id"], "meta")
