"""Command Center Apply queues the scored action through the autopilot queue.

POST /tenant/{id}/command-center/{campaign_id}/apply builds the action from
the stored nightly score (owner decisions: scale = +20% daily budget, fix =
-20%, pause = pause the campaign, watch = nothing to apply) and queues it
through the same path as POST /autopilot/actions, so the trust gate,
autopilot level, approvals and audit trail all apply.
"""

import datetime as dt
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


def _url(tenant_id: int, campaign_id: int) -> str:
    return f"/api/v1/tenant/{tenant_id}/command-center/{campaign_id}/apply"


async def _campaign(db, tenant_id, *, daily_budget_cents=10_000):
    from app.models import Campaign

    campaign = Campaign(
        tenant_id=tenant_id,
        platform="meta",
        external_id=f"ext_{uuid.uuid4().hex[:8]}",
        account_id="act_1",
        name="Spring Sale",
        status="active",
        daily_budget_cents=daily_budget_cents,
    )
    db.add(campaign)
    await db.flush()
    return campaign


async def _score(db, tenant_id, campaign, action):
    from app.models import FactScalingScore

    db.add(
        FactScalingScore(
            tenant_id=tenant_id,
            date=dt.datetime.now(dt.UTC).date() - dt.timedelta(days=1),
            platform="meta",
            entity_level="campaign",
            entity_id=str(campaign.id),
            entity_name=campaign.name,
            score={"scale": 0.5, "fix": -0.5, "watch": 0.0, "pause": -0.9}[action],
            action=action,
        )
    )
    await db.flush()


async def _healthy_signal(db, tenant_id):
    from app.models.trust_layer import FactSignalHealthDaily, SignalHealthStatus

    db.add(
        FactSignalHealthDaily(
            tenant_id=tenant_id,
            date=dt.datetime.now(dt.UTC).date() - dt.timedelta(days=1),
            platform="meta",
            account_id="act_1",
            emq_score=95.0,
            event_loss_pct=1.0,
            freshness_minutes=10,
            api_error_rate=0.1,
            status=SignalHealthStatus.OK,
        )
    )
    await db.flush()


async def _queued(db, tenant_id):
    from app.models.trust_layer import FactActionsQueue

    return (
        (
            await db.execute(
                select(FactActionsQueue).where(FactActionsQueue.tenant_id == tenant_id)
            )
        )
        .scalars()
        .all()
    )


@pytest.mark.parametrize(
    "action,expected_type,expected_amount",
    [("scale", "budget_increase", 20.0), ("fix", "budget_decrease", 20.0)],
)
async def test_budget_actions_are_queued_at_twenty_percent(
    authenticated_client: AsyncClient,
    db_session,
    test_tenant,
    action,
    expected_type,
    expected_amount,
):
    import json

    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid, daily_budget_cents=10_000)
    await _score(db_session, tid, campaign, action)
    await _healthy_signal(db_session, tid)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 200, resp.text
    queued = await _queued(db_session, tid)
    assert len(queued) == 1
    row = queued[0]
    assert row.action_type == expected_type
    assert row.entity_id == campaign.external_id
    assert row.platform == "meta"
    details = json.loads(row.action_json)
    assert details["amount"] == pytest.approx(expected_amount)  # dollars
    assert details["percentage"] == 20
    assert details["source"] == "command_center"
    assert resp.json()["data"]["action"]["action_type"] == expected_type


async def test_pause_suggestion_queues_a_pause(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "pause")
    await _healthy_signal(db_session, tid)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 200, resp.text
    assert (await _queued(db_session, tid))[0].action_type == "pause_campaign"


async def test_watch_has_nothing_to_apply(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "watch")

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 422
    assert await _queued(db_session, tid) == []


async def test_no_current_score_is_422(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 422
    assert "score" in resp.json()["detail"].lower()


async def test_budget_action_without_daily_budget_is_422(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid, daily_budget_cents=None)
    await _score(db_session, tid, campaign, "scale")

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 422
    assert "daily budget" in resp.json()["detail"].lower()


async def test_missing_signal_health_is_blocked_by_the_trust_gate(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 409
    assert await _queued(db_session, tid) == []


async def test_unknown_campaign_is_404(authenticated_client: AsyncClient, test_tenant):
    resp = await authenticated_client.post(_url(test_tenant["id"], 999_999_999))
    assert resp.status_code == 404


@pytest.mark.parametrize("role", ["viewer", "analyst"])
async def test_requires_manager_role(
    client: AsyncClient, db_session, test_tenant, role
):
    from tests.integration.test_autopilot_rbac import _headers_for_role

    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    headers = await _headers_for_role(db_session, tid, role)

    resp = await client.post(_url(tid, campaign.id), headers=headers)

    assert resp.status_code == 403
