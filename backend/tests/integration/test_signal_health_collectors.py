"""B-047: the signal-health rollup reads real collected data, not constants.

Each metric comes from a stored source of record:
- emq_score: platform EMQ measurements (``emq_measurements``), weighted by
  events received
- freshness_minutes: the newest successful ad-account sync
  (``tenant_ad_account.last_synced_at``)
- api_error_rate: failed or rate-limited CAPI deliveries / all deliveries
- event_loss_pct: unrecovered dead-letter events / all deliveries

A metric with no source data is None, never a default. Missing EMQ or
freshness makes the status CRITICAL, so the gate blocks (CLAUDE.md: missing
or stale signal data is blocked).
"""

import itertools
from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import text

from app.models.audit_services import EMQMeasurement, EMQStatus
from app.models.campaign_builder import (
    ConnectionStatus,
    TenantAdAccount,
    TenantPlatformConnection,
)
from app.models.capi_delivery import CAPIDeadLetterEntry, CAPIDeliveryLog
from app.models.trust_layer import SignalHealthStatus
from app.tasks.signal_health_rollup import determine_status, fetch_platform_metrics

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

DAY = date(2026, 12, 16)
NOON = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
_pixels = itertools.count()


async def _other_tenant(db_session) -> int:
    return (
        await db_session.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Other', 'other-b047', now(), now()) RETURNING id"
            )
        )
    ).scalar_one()


async def _connect(db_session, tenant_id, platform="meta", synced_minutes_ago=30):
    conn = TenantPlatformConnection(
        tenant_id=tenant_id, platform=platform, status=ConnectionStatus.CONNECTED.value
    )
    db_session.add(conn)
    await db_session.flush()
    if synced_minutes_ago is not None:
        db_session.add(
            TenantAdAccount(
                tenant_id=tenant_id,
                connection_id=conn.id,
                platform=platform,
                platform_account_id=f"act_{tenant_id}",
                name="Main",
                is_enabled=True,
                last_synced_at=datetime.now(timezone.utc)
                - timedelta(minutes=synced_minutes_ago),
            )
        )
    await db_session.flush()
    return conn


def _emq(tenant_id, score, received, platform="meta", day=DAY, status=None):
    return EMQMeasurement(
        tenant_id=tenant_id,
        platform=platform,
        pixel_id=f"px-{next(_pixels)}",
        measurement_date=day,
        event_type="Purchase",
        overall_score=score,
        events_received=received,
        events_matched=0,
        events_attributed=0,
        status=status or EMQStatus.CALCULATED,
    )


def _delivery(tenant_id, status, platform="meta", when=NOON):
    return CAPIDeliveryLog(
        tenant_id=tenant_id,
        platform=platform,
        event_name="Purchase",
        event_time=when,
        delivery_time=when,
        status=status,
        latency_ms=10.0,
    )


def _dead_letter(tenant_id, status="pending", platform="meta", when=NOON):
    return CAPIDeadLetterEntry(
        tenant_id=tenant_id,
        platform=platform,
        event_name="Purchase",
        event_data={},
        failure_reason="timeout",
        failure_category="network_error",
        error_message="timeout",
        retry_count=3,
        max_retries=3,
        status=status,
        first_failure_at=when,
        last_failure_at=when,
    )


async def test_metrics_come_from_collected_data(db_session, test_tenant):
    tid = test_tenant["id"]
    other = await _other_tenant(db_session)
    await _connect(db_session, tid, synced_minutes_ago=30)

    db_session.add_all(
        [
            _emq(tid, 90.0, 300),
            _emq(tid, 70.0, 100),  # weighted: (90*300 + 70*100) / 400 = 85
            _emq(tid, 10.0, 999, status=EMQStatus.FAILED),  # not a measurement
            _emq(tid, 10.0, 999, day=DAY - timedelta(days=1)),  # other day
            _emq(tid, 10.0, 999, platform="google"),  # other platform
            _emq(other, 10.0, 999),  # other tenant
        ]
    )
    db_session.add_all(
        [_delivery(tid, "success") for _ in range(96)]
        + [_delivery(tid, "failed") for _ in range(3)]
        + [_delivery(tid, "rate_limited")]
        + [_delivery(other, "failed") for _ in range(50)]
        + [_delivery(tid, "failed", when=NOON - timedelta(days=2))]
    )
    db_session.add_all(
        [
            _dead_letter(tid),
            _dead_letter(tid),
            _dead_letter(tid, status="recovered"),
            _dead_letter(other),
        ]
    )
    await db_session.flush()

    m = await fetch_platform_metrics(db_session, tid, "meta", DAY)

    assert m["emq_score"] == pytest.approx(85.0)
    assert 29 <= m["freshness_minutes"] <= 31
    assert m["api_error_rate"] == pytest.approx(4.0)  # (3 failed + 1 limited) / 100
    assert m["event_loss_pct"] == pytest.approx(2.0)  # 2 unrecovered / 100


async def test_no_emq_measurement_is_missing_and_blocks(db_session, test_tenant):
    tid = test_tenant["id"]
    await _connect(db_session, tid, synced_minutes_ago=5)

    m = await fetch_platform_metrics(db_session, tid, "meta", DAY)

    assert m["emq_score"] is None
    assert m["api_error_rate"] is None  # no deliveries: unknown, not 0
    assert m["event_loss_pct"] is None
    status = determine_status(
        m["emq_score"], m["event_loss_pct"], m["freshness_minutes"], m["api_error_rate"]
    )
    assert status == SignalHealthStatus.CRITICAL


async def test_never_synced_account_has_no_freshness(db_session, test_tenant):
    tid = test_tenant["id"]
    await _connect(db_session, tid, synced_minutes_ago=None)
    db_session.add(_emq(tid, 95.0, 10))
    await db_session.flush()

    m = await fetch_platform_metrics(db_session, tid, "meta", DAY)

    assert m["freshness_minutes"] is None
    assert (
        determine_status(m["emq_score"], None, m["freshness_minutes"], None)
        == SignalHealthStatus.CRITICAL
    )


async def test_future_sync_timestamp_is_not_fresh(db_session, test_tenant):
    tid = test_tenant["id"]
    await _connect(db_session, tid, synced_minutes_ago=-120)

    m = await fetch_platform_metrics(db_session, tid, "meta", DAY)

    assert m["freshness_minutes"] is None


async def test_disconnected_platform_has_no_metrics(db_session, test_tenant):
    assert (
        await fetch_platform_metrics(db_session, test_tenant["id"], "meta", DAY) is None
    )


def test_missing_core_signals_are_reported_as_issues():
    from app.tasks.signal_health_rollup import generate_actions, generate_issues

    issues = generate_issues(None, None, None, None)
    assert any("EMQ" in i and "no" in i.lower() for i in issues)
    assert any("sync" in i.lower() for i in issues)
    actions = generate_actions(None, None, None, None, "meta")
    assert any("EMQ" in a for a in actions)


async def _add_account(db_session, tenant_id, conn, synced_minutes_ago, n):
    db_session.add(
        TenantAdAccount(
            tenant_id=tenant_id,
            connection_id=conn.id,
            platform="meta",
            platform_account_id=f"act_{tenant_id}_{n}",
            name=f"Account {n}",
            is_enabled=True,
            last_synced_at=(
                None
                if synced_minutes_ago is None
                else datetime.now(timezone.utc) - timedelta(minutes=synced_minutes_ago)
            ),
        )
    )
    await db_session.flush()


async def test_stale_account_is_not_masked_by_a_fresh_one(db_session, test_tenant):
    """Trust-gate review F6: freshness is the oldest enabled account, not the newest."""
    tid = test_tenant["id"]
    conn = await _connect(db_session, tid, synced_minutes_ago=10)
    await _add_account(db_session, tid, conn, 600, 2)

    m = await fetch_platform_metrics(db_session, tid, "meta", DAY)

    assert 599 <= m["freshness_minutes"] <= 601


async def test_never_synced_enabled_account_makes_freshness_unknown(
    db_session, test_tenant
):
    tid = test_tenant["id"]
    conn = await _connect(db_session, tid, synced_minutes_ago=10)
    await _add_account(db_session, tid, conn, None, 2)

    m = await fetch_platform_metrics(db_session, tid, "meta", DAY)

    assert m["freshness_minutes"] is None
