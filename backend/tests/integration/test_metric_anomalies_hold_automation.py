"""Unusual campaign results hold automation, the way degraded signals do.

The nightly rollup marks a platform DEGRADED when its last complete day is far
outside the previous 28. Every execution path reads that status, so approved
actions wait and resume by themselves once a later rollup is clean.
"""

import datetime as dt
import json

import pytest
from sqlalchemy import select, update

from app.autopilot.gate import evaluate_signal_health
from app.models import Campaign, CampaignMetric
from app.models.audit_services import EMQMeasurement, EMQStatus
from app.models.campaign_builder import (
    ConnectionStatus,
    TenantAdAccount,
    TenantPlatformConnection,
)
from app.models.trust_layer import (
    FactActionsQueue,
    FactSignalHealthDaily,
    SignalHealthStatus,
)
from app.quality.metric_history import find_metric_anomalies
from app.tasks.signal_health_rollup import _rollup_tenant

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

YESTERDAY = dt.datetime.now(dt.UTC).date() - dt.timedelta(days=1)


def _ordinary(days=range(2, 16)):
    return {day: 100 + day % 4 for day in days}


async def _platform(db, tenant_id, spend_by_days_ago, *, platform="meta", tz="UTC"):
    """Connect a healthy platform with daily spend, keyed by days before today."""
    connection = TenantPlatformConnection(
        tenant_id=tenant_id, platform=platform, status=ConnectionStatus.CONNECTED.value
    )
    campaign = Campaign(
        tenant_id=tenant_id,
        platform=platform,
        external_id=f"c-{platform}",
        account_id="act_1",
        name="Campaign",
        status="active",
    )
    db.add_all([connection, campaign])
    await db.flush()
    db.add(
        TenantAdAccount(
            tenant_id=tenant_id,
            connection_id=connection.id,
            platform=platform,
            platform_account_id="act_1",
            name="Main",
            timezone=tz,
            is_enabled=True,
            last_synced_at=dt.datetime.now(dt.UTC),
        )
    )
    db.add(
        EMQMeasurement(
            tenant_id=tenant_id,
            platform=platform,
            pixel_id=f"px-{platform}",
            measurement_date=YESTERDAY,
            event_type="Purchase",
            overall_score=95.0,
            events_received=100,
            events_matched=0,
            events_attributed=0,
            status=EMQStatus.CALCULATED,
        )
    )
    for days_ago, spend in spend_by_days_ago.items():
        db.add(
            CampaignMetric(
                tenant_id=tenant_id,
                campaign_id=campaign.id,
                date=YESTERDAY - dt.timedelta(days=days_ago - 1),
                spend_cents=spend * 100,
                revenue_cents=spend * 400,
                conversions=spend // 10,
            )
        )
    await db.flush()


async def _rollup(db, tenant_id):
    await _rollup_tenant(db, tenant_id, YESTERDAY)
    await db.flush()
    rows = await db.execute(
        select(FactSignalHealthDaily).where(
            FactSignalHealthDaily.tenant_id == tenant_id
        )
    )
    return {row.platform: row for row in rows.scalars()}


async def _panel(client, tenant_id):
    resp = await client.get(f"/api/v1/trust/tenant/{tenant_id}/trust-gate")
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]


async def test_ordinary_results_let_automation_run(
    authenticated_client, db_session, test_tenant
):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 101, **_ordinary()})

    rows = await _rollup(db_session, tid)

    assert rows["meta"].status == SignalHealthStatus.OK
    assert (await evaluate_signal_health(db_session, tid)).allowed
    panel = await _panel(authenticated_client, tid)
    assert "increase_budget" in panel["allowed_actions"]


async def test_a_spike_holds_automation_and_the_panel_agrees(
    authenticated_client, db_session, test_tenant
):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 5000, **_ordinary()})

    rows = await _rollup(db_session, tid)

    assert rows["meta"].status == SignalHealthStatus.DEGRADED
    assert "spend" in rows["meta"].issues
    assert not (await evaluate_signal_health(db_session, tid)).allowed

    panel = await _panel(authenticated_client, tid)
    assert panel["signal_health"]["score"] < 70
    assert panel["signal_health"]["status"] == "degraded"
    assert any("meta" in i and "spend" in i for i in panel["signal_health"]["issues"])
    assert set(panel["allowed_actions"]) == {"pause_all", "emergency_stop"}

    resp = await authenticated_client.post(
        f"/api/v1/trust/tenant/{tid}/trust-gate/evaluate",
        json={"action_type": "update_budget", "entity_id": "c-1"},
    )
    assert resp.json()["data"]["decision"] == "hold"


async def test_one_platform_is_enough_and_is_not_averaged_away(db_session, test_tenant):
    tid = test_tenant["id"]
    big = {day: spend * 1000 for day, spend in _ordinary().items()}
    await _platform(db_session, tid, {1: 101000, **big})
    await _platform(db_session, tid, {1: 900, **_ordinary()}, platform="google")

    rows = await _rollup(db_session, tid)

    assert rows["meta"].status == SignalHealthStatus.OK
    assert rows["google"].status == SignalHealthStatus.DEGRADED
    assert not (await evaluate_signal_health(db_session, tid)).allowed


async def test_too_little_history_does_not_hold(db_session, test_tenant):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 5000, 2: 100, 3: 101})

    rows = await _rollup(db_session, tid)

    assert rows["meta"].status == SignalHealthStatus.OK


async def _synced_at(db, tenant_id, when):
    await db.execute(
        update(TenantAdAccount)
        .where(TenantAdAccount.tenant_id == tenant_id)
        .values(last_synced_at=when)
    )


@pytest.mark.parametrize(
    ("timezone", "judged"), [("UTC", True), ("America/Los_Angeles", False)]
)
async def test_a_day_that_has_not_ended_there_is_not_judged(
    db_session, test_tenant, timezone, judged
):
    """At the 02:00 UTC rollup, yesterday is still running in the Americas."""
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 20, **_ordinary()}, tz=timezone)
    today = YESTERDAY + dt.timedelta(days=1)
    await _synced_at(db_session, tid, dt.datetime.combine(today, dt.time(2), dt.UTC))

    issues = await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)

    assert bool(issues) is judged


async def test_an_earlier_complete_day_is_judged_instead(db_session, test_tenant):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 20, 2: 5000, **_ordinary(range(3, 17))})
    # Last synced during yesterday, so the day before is the last complete one.
    await _synced_at(
        db_session, tid, dt.datetime.combine(YESTERDAY, dt.time(12), dt.UTC)
    )

    issues = await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)

    assert any("spend" in issue for issue in issues)


async def test_another_tenants_spike_is_ignored(db_session, test_tenant):
    from app.base_models import Tenant

    other = Tenant(name="Other", slug="other-anomaly")
    db_session.add(other)
    await db_session.flush()
    await _platform(db_session, other.id, {1: 5000, **_ordinary()})
    await _platform(db_session, test_tenant["id"], {1: 101, **_ordinary()})

    rows = await _rollup(db_session, test_tenant["id"])

    assert rows["meta"].status == SignalHealthStatus.OK


async def _budget_change(db, tenant_id, *, days_ago=1, **overrides):
    """Record a +50% Meta budget change applied to the campaign."""
    values = {
        "tenant_id": tenant_id,
        "date": YESTERDAY,
        "action_type": "budget_increase",
        "entity_type": "campaign",
        "entity_id": "c-meta",
        "platform": "meta",
        "action_json": json.dumps({"amount": 50}),
        "after_value": json.dumps({"daily_budget": "15000"}),
        "status": "applied",
        "applied_at": dt.datetime.combine(
            YESTERDAY - dt.timedelta(days=days_ago - 1), dt.time(1), dt.UTC
        ),
        **overrides,
    }
    db.add(FactActionsQueue(**values))
    await db.flush()


async def test_autopilots_own_budget_change_does_not_hold(db_session, test_tenant):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 152, **_ordinary()})
    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)

    await _budget_change(db_session, tid)

    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY) == []


async def test_changes_on_different_days_add_up(db_session, test_tenant):
    tid = test_tenant["id"]
    # +50% three days ago, then +50% yesterday.
    spend = {1: 228, 2: 152, 3: 152, **_ordinary(range(4, 18))}
    await _platform(db_session, tid, spend)
    await _budget_change(db_session, tid, days_ago=3)
    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)

    await _budget_change(db_session, tid)

    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY) == []


async def test_a_runaway_after_a_budget_change_still_holds(db_session, test_tenant):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 5000, **_ordinary()})
    await _budget_change(db_session, tid)

    issues = await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)

    assert any("spend" in issue for issue in issues)


async def test_autopilot_pausing_a_campaign_does_not_hold(db_session, test_tenant):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 0, **_ordinary()})
    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)
    await _budget_change(
        db_session,
        tid,
        action_type="pause_campaign",
        action_json="{}",
        after_value=json.dumps({"status": "PAUSED"}),
    )

    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY) == []


@pytest.mark.parametrize(
    "change",
    [
        {"status": "approved", "applied_at": None},
        {"status": "rolled_back"},
        {"platform": "google"},
        {"entity_id": "someone-elses-campaign"},
        {"entity_type": "adset"},
        {"days_ago": 0},  # after the day being judged
        {"after_value": "not json"},
        {"action_json": "[]"},
    ],
    ids=lambda change: next(iter(change)),
)
async def test_changes_that_explain_nothing(db_session, test_tenant, change):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 152, **_ordinary()})
    await _budget_change(db_session, tid, **change)

    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)


async def test_another_tenants_budget_change_explains_nothing(db_session, test_tenant):
    from app.base_models import Tenant

    other = Tenant(name="Other", slug="other-budget-change")
    db_session.add(other)
    await db_session.flush()
    await _platform(db_session, test_tenant["id"], {1: 152, **_ordinary()})
    await _budget_change(db_session, other.id)

    assert await find_metric_anomalies(db_session, test_tenant["id"], "meta", YESTERDAY)


async def _paused(db, tenant_id, days_ago):
    await _budget_change(
        db,
        tenant_id,
        days_ago=days_ago,
        action_type="pause_campaign",
        action_json="{}",
        after_value=json.dumps({"status": "PAUSED"}),
    )


async def test_a_collapse_after_a_pause_was_undone_elsewhere_still_holds(
    db_session, test_tenant
):
    """Someone resumed it on the platform: it spends, so it is not paused."""
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 20, **_ordinary()})
    await _paused(db_session, tid, days_ago=5)

    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)


async def test_a_campaign_we_resumed_is_expected_to_spend(db_session, test_tenant):
    tid = test_tenant["id"]
    await _platform(db_session, tid, {1: 0, **_ordinary()})
    await _paused(db_session, tid, days_ago=5)
    await _budget_change(
        db_session,
        tid,
        days_ago=4,
        action_type="enable_campaign",
        action_json="{}",
        after_value=json.dumps({"status": "ACTIVE"}),
    )

    assert await find_metric_anomalies(db_session, tid, "meta", YESTERDAY)
