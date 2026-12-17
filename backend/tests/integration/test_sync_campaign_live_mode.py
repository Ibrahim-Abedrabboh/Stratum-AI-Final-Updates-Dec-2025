"""Single-campaign sync in live mode never reports work it did not do.

B-052: with use_mock_ad_data off, sync_campaign_data skipped every step,
then committed, published sync_complete and returned "success".
"""

import uuid
from unittest.mock import patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def make_campaign(sync_engine):
    created: list[int] = []

    def _make(platform: str) -> tuple[int, int]:
        with Session(sync_engine) as s:
            tenant_id = s.execute(
                text(
                    "INSERT INTO tenants (name, slug, created_at, updated_at) "
                    "VALUES ('Sync', :slug, now(), now()) RETURNING id"
                ),
                {"slug": f"sync-{uuid.uuid4().hex[:8]}"},
            ).scalar_one()
            campaign_id = s.execute(
                text(
                    "INSERT INTO campaigns (tenant_id, platform, external_id, "
                    "account_id, name, status, created_at, updated_at) VALUES "
                    "(:t, :p, :ext, 'act_1', 'Live', 'active', now(), now()) "
                    "RETURNING id"
                ),
                {"t": tenant_id, "p": platform, "ext": uuid.uuid4().hex},
            ).scalar_one()
            s.commit()
        created.append(tenant_id)
        return tenant_id, campaign_id

    yield _make
    with Session(sync_engine) as s:
        for tenant_id in created:
            s.execute(
                text("DELETE FROM campaigns WHERE tenant_id = :t"), {"t": tenant_id}
            )
            s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


@pytest.fixture(autouse=True)
def _clear_handoff_keys():
    """Each test starts without a pending hand-off for its tenant."""
    from app.workers.tasks.helpers import _get_redis_client

    def _clear():
        client = _get_redis_client()
        for key in client.scan_iter("sync:platform-handoff:*"):
            client.delete(key)

    _clear()
    yield
    _clear()


def _run(tenant_id: int, campaign_id: int):
    from app.workers.tasks import sync as mod

    with (
        patch.object(mod.settings, "use_mock_ad_data", False),
        patch.object(mod, "publish_event") as publish,
        patch.object(mod.sync_platform_campaigns, "delay") as delay,
    ):
        result = mod.sync_campaign_data.apply(args=(tenant_id, campaign_id)).get()
    return result, publish, delay


def _last_synced(sync_engine, campaign_id: int):
    with Session(sync_engine) as s:
        return s.execute(
            text("SELECT last_synced_at FROM campaigns WHERE id = :i"),
            {"i": campaign_id},
        ).scalar_one()


def test_live_sync_hands_off_to_platform_sync(sync_engine, make_campaign):
    tenant_id, campaign_id = make_campaign("meta")

    result, publish, delay = _run(tenant_id, campaign_id)

    assert result["status"] == "delegated"
    delay.assert_called_once_with(tenant_id, "meta")
    assert not any(c.args[1] == "sync_complete" for c in publish.call_args_list)
    assert _last_synced(sync_engine, campaign_id) is None


def test_live_sync_reports_unsupported_platform(sync_engine, make_campaign):
    tenant_id, campaign_id = make_campaign("google")

    result, publish, delay = _run(tenant_id, campaign_id)

    assert result["status"] == "unsupported_platform"
    delay.assert_not_called()
    assert not any(c.args[1] == "sync_complete" for c in publish.call_args_list)


def test_repeated_live_syncs_queue_one_platform_sync(sync_engine, make_campaign):
    """Each click on POST /campaigns/{id}/sync must not stack another full
    tenant-platform sync while one is already queued."""
    tenant_id, campaign_id = make_campaign("meta")

    first, _, first_delay = _run(tenant_id, campaign_id)
    second, _, second_delay = _run(tenant_id, campaign_id)

    assert first["status"] == "delegated"
    first_delay.assert_called_once_with(tenant_id, "meta")
    assert second["status"] == "already_queued"
    second_delay.assert_not_called()


def test_failed_handoff_does_not_block_the_next_sync(sync_engine, make_campaign):
    """If queueing the platform sync fails, the dedupe key must not block a
    retry for the next five minutes."""
    from app.workers.tasks import sync as mod

    tenant_id, campaign_id = make_campaign("meta")

    with (
        patch.object(mod.settings, "use_mock_ad_data", False),
        patch.object(mod, "publish_event"),
        patch.object(
            mod.sync_platform_campaigns, "delay", side_effect=ConnectionError("broker")
        ),
    ):
        mod.sync_campaign_data.apply(args=(tenant_id, campaign_id))

    result, _, delay = _run(tenant_id, campaign_id)

    assert result["status"] == "delegated"
    delay.assert_called_once_with(tenant_id, "meta")
