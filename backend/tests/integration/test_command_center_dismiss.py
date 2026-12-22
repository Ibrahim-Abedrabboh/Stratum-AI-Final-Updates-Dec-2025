"""Command Center Dismiss hides a recommendation until it changes.

POST /tenant/{id}/command-center/{campaign_id}/dismiss records the
dismissal in ``command_center_dismissals`` (nothing executes, and nothing is
added to the autopilot actions queue).
Owner decision: the campaign stays hidden from GET .../command-center while
its nightly recommendation stays the same, and comes back as soon as the
recommendation changes.
"""

import datetime as dt
import json
import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


def _today() -> dt.date:
    return dt.datetime.now(dt.UTC).date()


def _dismiss_url(tenant_id: int, campaign_id: int) -> str:
    return f"/api/v1/tenant/{tenant_id}/command-center/{campaign_id}/dismiss"


def _list_url(tenant_id: int) -> str:
    return f"/api/v1/tenant/{tenant_id}/command-center"


async def _campaign(db, tenant_id, name="Spring Sale"):
    from app.models import Campaign

    campaign = Campaign(
        tenant_id=tenant_id,
        platform="meta",
        currency="USD",
        external_id=f"ext_{uuid.uuid4().hex[:8]}",
        account_id="act_1",
        name=name,
        status="active",
        daily_budget_cents=10_000,
    )
    db.add(campaign)
    await db.flush()
    return campaign


async def _score(db, tenant_id, campaign, action, days_ago=1):
    from app.models import FactScalingScore

    db.add(
        FactScalingScore(
            tenant_id=tenant_id,
            date=_today() - dt.timedelta(days=days_ago),
            platform="meta",
            entity_level="campaign",
            entity_id=str(campaign.id),
            entity_name=campaign.name,
            score={"scale": 0.5, "fix": -0.5, "watch": 0.0, "pause": -0.9}[action],
            action=action,
        )
    )
    await db.flush()


async def _listed_ids(client: AsyncClient, tenant_id: int) -> tuple[set[int], dict]:
    resp = await client.get(_list_url(tenant_id))
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    return {item["campaign_id"] for item in data["items"]}, data["summary"]


async def _queue_rows(db, tenant_id):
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


async def _dismissals(db, tenant_id):
    from app.models import CommandCenterDismissal

    return (
        (
            await db.execute(
                select(CommandCenterDismissal).where(
                    CommandCenterDismissal.tenant_id == tenant_id
                )
            )
        )
        .scalars()
        .all()
    )


async def test_dismiss_records_it_and_hides_the_campaign(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    dismissed = await _campaign(db_session, tid, "Dismissed")
    kept = await _campaign(db_session, tid, "Kept")
    await _score(db_session, tid, dismissed, "scale")
    await _score(db_session, tid, kept, "fix")

    resp = await authenticated_client.post(
        _dismiss_url(tid, dismissed.id),
        json={
            "expected_action": "scale",
            "score_date": (_today() - dt.timedelta(days=1)).isoformat(),
        },
    )

    assert resp.status_code == 200, resp.text
    assert resp.json()["data"]["dismissed_action"] == "scale"
    assert await _queue_rows(db_session, tid) == []
    rows = await _dismissals(db_session, tid)
    assert len(rows) == 1
    row = rows[0]
    assert row.campaign_id == dismissed.id
    assert row.dismissed_action == "scale"
    assert row.score_date == _today() - dt.timedelta(days=1)
    assert row.scaling_score == 0.5

    ids, summary = await _listed_ids(authenticated_client, tid)
    assert ids == {kept.id}
    assert summary["dismissed"] == 1
    assert summary["total"] == 1
    assert summary["scale"] == 0


async def test_stays_hidden_while_the_recommendation_is_unchanged(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale", days_ago=1)
    resp = await authenticated_client.post(_dismiss_url(tid, campaign.id))
    assert resp.status_code == 200, resp.text

    # Tonight's run scores it "scale" again.
    await _score(db_session, tid, campaign, "scale", days_ago=0)

    ids, _ = await _listed_ids(authenticated_client, tid)
    assert campaign.id not in ids


async def test_comes_back_when_the_recommendation_changes(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale", days_ago=1)
    await authenticated_client.post(_dismiss_url(tid, campaign.id))

    await _score(db_session, tid, campaign, "fix", days_ago=0)

    ids, _ = await _listed_ids(authenticated_client, tid)
    assert campaign.id in ids


async def test_change_then_change_back_still_shows_it(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale", days_ago=2)
    await authenticated_client.post(_dismiss_url(tid, campaign.id))

    # The recommendation changed (scale -> fix -> scale): the dismissal ended
    # when it changed, so the new "scale" is shown.
    await _score(db_session, tid, campaign, "fix", days_ago=1)
    await _score(db_session, tid, campaign, "scale", days_ago=0)

    ids, _ = await _listed_ids(authenticated_client, tid)
    assert campaign.id in ids


async def test_dismissing_twice_records_one_dismissal(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "fix")

    first = await authenticated_client.post(_dismiss_url(tid, campaign.id))
    second = await authenticated_client.post(_dismiss_url(tid, campaign.id))

    assert first.status_code == 200
    assert second.status_code == 200
    assert second.json()["data"]["already_dismissed"] is True
    assert len(await _dismissals(db_session, tid)) == 1


async def test_dismiss_needs_no_signal_health(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    # Dismiss changes nothing on an ad platform, so the trust gate (which
    # blocks Apply without signal health) does not apply to it.
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "pause")

    resp = await authenticated_client.post(_dismiss_url(tid, campaign.id))

    assert resp.status_code == 200, resp.text


async def test_score_the_user_saw_must_still_be_current(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "fix")

    resp = await authenticated_client.post(
        _dismiss_url(tid, campaign.id), json={"expected_action": "scale"}
    )

    assert resp.status_code == 409
    assert await _dismissals(db_session, tid) == []


@pytest.mark.parametrize(
    "status", ["queued", "pending_approval", "approved", "applying"]
)
async def test_refused_while_an_action_is_open(
    authenticated_client: AsyncClient, db_session, test_tenant, status
):
    # A dismissal must not hide a budget change that is still waiting or
    # running for the same campaign.
    from app.models.trust_layer import FactActionsQueue

    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    db_session.add(
        FactActionsQueue(
            tenant_id=tid,
            date=_today(),
            action_type="budget_increase",
            entity_type="campaign",
            entity_id=campaign.external_id,
            entity_name=campaign.name,
            platform="meta",
            action_json=json.dumps({"source": "command_center"}),
            status=status,
        )
    )
    await db_session.flush()

    resp = await authenticated_client.post(_dismiss_url(tid, campaign.id))

    assert resp.status_code == 409
    assert await _dismissals(db_session, tid) == []
    ids, _ = await _listed_ids(authenticated_client, tid)
    assert campaign.id in ids


async def test_no_current_score_is_422(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)

    resp = await authenticated_client.post(_dismiss_url(tid, campaign.id))

    assert resp.status_code == 422


async def test_unknown_campaign_is_404(authenticated_client: AsyncClient, test_tenant):
    resp = await authenticated_client.post(_dismiss_url(test_tenant["id"], 999_999_999))
    assert resp.status_code == 404


async def test_other_tenants_campaign_cannot_be_dismissed(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    from app.base_models import Tenant

    other = Tenant(name="Other", slug="cc-dismiss-iso", plan="professional")
    db_session.add(other)
    await db_session.flush()
    campaign = await _campaign(db_session, other.id)
    await _score(db_session, other.id, campaign, "scale")

    via_own_tenant = await authenticated_client.post(
        _dismiss_url(test_tenant["id"], campaign.id)
    )
    via_other_tenant = await authenticated_client.post(
        _dismiss_url(other.id, campaign.id)
    )

    assert via_own_tenant.status_code == 404
    assert via_other_tenant.status_code == 403
    assert await _dismissals(db_session, other.id) == []


@pytest.mark.parametrize("role", ["viewer", "analyst"])
async def test_requires_manager_role(
    client: AsyncClient, db_session, test_tenant, role
):
    from tests.integration.test_autopilot_rbac import _headers_for_role

    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    headers = await _headers_for_role(db_session, tid, role)

    resp = await client.post(_dismiss_url(tid, campaign.id), headers=headers)

    assert resp.status_code == 403


async def test_apply_is_refused_on_a_dismissed_recommendation(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    # A page loaded before the dismissal must not queue a change for a
    # campaign that is now hidden from the Command Center.
    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    resp = await authenticated_client.post(_dismiss_url(tid, campaign.id))
    assert resp.status_code == 200, resp.text

    applied = await authenticated_client.post(
        f"/api/v1/tenant/{tid}/command-center/{campaign.id}/apply",
        json={"expected_action": "scale"},
    )

    assert applied.status_code == 409
    assert "dismissed" in applied.json()["detail"]
    assert await _queue_rows(db_session, tid) == []


async def test_old_open_action_outside_the_apply_window_does_not_block(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    # Same window as Apply's duplicate check (score day - 7 days): an older
    # row stuck in "applying" must not block Dismiss forever.
    from app.models.trust_layer import FactActionsQueue

    tid = test_tenant["id"]
    campaign = await _campaign(db_session, tid)
    await _score(db_session, tid, campaign, "scale")
    db_session.add(
        FactActionsQueue(
            tenant_id=tid,
            date=_today() - dt.timedelta(days=30),
            action_type="budget_increase",
            entity_type="campaign",
            entity_id=campaign.external_id,
            entity_name=campaign.name,
            platform="meta",
            action_json=json.dumps({"source": "command_center"}),
            status="applying",
        )
    )
    await db_session.flush()

    resp = await authenticated_client.post(_dismiss_url(tid, campaign.id))

    assert resp.status_code == 200, resp.text
