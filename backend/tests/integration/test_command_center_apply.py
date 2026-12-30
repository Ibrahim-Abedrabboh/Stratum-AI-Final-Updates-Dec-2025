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


async def _campaign(
    db, tenant_id, *, daily_budget_cents=10_000, platform="meta", currency="USD"
):
    from app.models import Campaign

    campaign = Campaign(
        tenant_id=tenant_id,
        platform=platform,
        currency=currency,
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


async def _healthy_signal(db, tenant_id, status=None):
    from app.models.trust_layer import FactSignalHealthDaily, SignalHealthStatus

    status = status or SignalHealthStatus.OK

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
            status=status,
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


# -----------------------------------------------------------------------------
# Review follow-ups (trust-gate-reviewer)
# -----------------------------------------------------------------------------


async def test_second_apply_while_first_is_open_is_409(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    """Repeated clicks must not stack +20% changes."""
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    await _healthy_signal(db_session, tid)

    first = await authenticated_client.post(_url(tid, campaign.id))
    second = await authenticated_client.post(_url(tid, campaign.id))

    assert first.status_code == 200, first.text
    assert second.status_code == 409
    assert "already" in second.json()["detail"].lower()
    assert len(await _queued(db_session, tid)) == 1


async def test_reapply_on_the_same_score_after_it_ran_is_409(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    await _healthy_signal(db_session, tid)

    first = await authenticated_client.post(_url(tid, campaign.id))
    assert first.status_code == 200, first.text
    row = (await _queued(db_session, tid))[0]
    row.status = "applied"
    await db_session.flush()

    again = await authenticated_client.post(_url(tid, campaign.id))
    assert again.status_code == 409
    assert len(await _queued(db_session, tid)) == 1


@pytest.mark.parametrize("platform", ["google", "tiktok", "snapchat"])
async def test_budget_apply_is_meta_only_for_now(
    authenticated_client: AsyncClient, db_session, test_tenant, platform
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid, platform=platform)
    await _score(db_session, tid, campaign, "scale")
    await _healthy_signal(db_session, tid)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 422
    assert "meta" in resp.json()["detail"].lower()
    assert await _queued(db_session, tid) == []


async def test_pause_apply_works_on_other_platforms(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid, platform="google")
    await _score(db_session, tid, campaign, "pause")
    await _healthy_signal(db_session, tid)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 200, resp.text


async def test_budget_apply_refuses_non_usd(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid, currency="EUR")
    await _score(db_session, tid, campaign, "scale")
    await _healthy_signal(db_session, tid)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 422
    assert "usd" in resp.json()["detail"].lower()


async def test_score_the_user_saw_must_still_be_current(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    """The page sends the action and score day it showed; if the stored
    score has changed since, nothing is queued."""
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    await _healthy_signal(db_session, tid)

    stale = await authenticated_client.post(
        _url(tid, campaign.id),
        json={"expected_action": "fix", "score_date": "2026-01-01"},
    )
    assert stale.status_code == 409
    assert await _queued(db_session, tid) == []

    day = (dt.datetime.now(dt.UTC).date() - dt.timedelta(days=1)).isoformat()
    ok = await authenticated_client.post(
        _url(tid, campaign.id), json={"expected_action": "scale", "score_date": day}
    )
    assert ok.status_code == 200, ok.text


async def test_degraded_health_with_guarded_auto_returns_pending_not_500(
    authenticated_client: AsyncClient, db_session, test_tenant, monkeypatch
):
    """Level 1 would auto-approve a budget decrease, but degraded health
    holds it for approval; the response must say so instead of a 500."""
    from unittest.mock import AsyncMock

    from app.api.v1.endpoints import autopilot as autopilot_mod
    from app.models.trust_layer import SignalHealthStatus

    monkeypatch.setattr(
        autopilot_mod,
        "get_tenant_features",
        AsyncMock(return_value={"autopilot_level": 1}),
    )
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "fix")
    await _healthy_signal(db_session, tid, status=SignalHealthStatus.DEGRADED)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["auto_approved"] is False
    assert data["requires_approval"] is True
    assert (await _queued(db_session, tid))[0].status == "pending_approval"


async def test_advisory_queues_without_auto_approving(
    authenticated_client: AsyncClient, db_session, test_tenant, monkeypatch
):
    """Level 1 would auto-approve and run a budget decrease. In Advisory it
    stays a recommendation, and approving it is refused with the reason."""
    from unittest.mock import AsyncMock, MagicMock

    from app.api.v1.endpoints import autopilot as autopilot_mod

    monkeypatch.setattr(
        autopilot_mod,
        "get_tenant_features",
        AsyncMock(return_value={"autopilot_level": 1}),
    )
    dispatch = MagicMock()
    monkeypatch.setattr(autopilot_mod, "_dispatch_single_action", dispatch)
    monkeypatch.setattr(autopilot_mod, "_dispatch_tenant_queue", dispatch)
    tid = test_tenant["id"]
    settings = await authenticated_client.put(
        f"/api/v1/tenant/{tid}/autopilot/enforcement/settings",
        json={"default_mode": "advisory"},
    )
    assert settings.status_code == 200, settings.text
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "fix")
    await _healthy_signal(db_session, tid)

    resp = await authenticated_client.post(_url(tid, campaign.id))

    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["auto_approved"] is False
    assert "Advisory" in data["reason"]
    action = (await _queued(db_session, tid))[0]
    assert action.status == "queued"

    base = f"/api/v1/tenant/{tid}/autopilot/actions"
    for url in (f"{base}/{action.id}/approve", f"{base}/approve-all"):
        refused = await authenticated_client.post(url)
        assert refused.status_code == 409, refused.text
        assert "Advisory" in refused.json()["detail"]
    dispatch.assert_not_called()
