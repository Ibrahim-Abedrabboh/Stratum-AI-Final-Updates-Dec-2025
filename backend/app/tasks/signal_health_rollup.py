# =============================================================================
# Stratum AI - Signal Health Daily Rollup Task
# =============================================================================
"""
Celery task for daily signal health rollup.
Aggregates platform metrics and calculates health status for each tenant.
"""

import logging
import math
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence

from celery import shared_task
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.analytics.logic.signal_health import SignalHealthResult, signal_health
from app.db.session import async_session_factory
from app.db.tenant_context import tenant_scope
from app.models.trust_layer import FactSignalHealthDaily, SignalHealthStatus
from app.quality.metric_history import find_metric_anomalies

logger = logging.getLogger(__name__)


# =============================================================================
# Configuration
# =============================================================================

# Thresholds for status determination
THRESHOLDS = {
    "critical": {
        "emq_score_below": 70,
        "event_loss_above": 20,
        "freshness_above": 360,
        "api_error_above": 10,
    },
    "degraded": {
        "emq_score_below": 80,
        "event_loss_above": 10,
        "freshness_above": 180,
        "api_error_above": 5,
    },
    "risk": {
        "emq_score_below": 90,
        "event_loss_above": 5,
        "freshness_above": 60,
        "api_error_above": 2,
    },
}

PLATFORMS = ["meta", "google", "tiktok", "snapchat"]


# =============================================================================
# Helper Functions
# =============================================================================


def determine_status(
    emq_score: Optional[float],
    event_loss_pct: Optional[float],
    freshness_minutes: Optional[int],
    api_error_rate: Optional[float],
    anomalies: Sequence[str] = (),
) -> SignalHealthStatus:
    """
    Determine signal health status based on metrics.

    Returns the worst status among all metrics. EMQ and freshness are the
    core signals: if either is missing or NaN the status is CRITICAL, so the
    execution gate blocks instead of treating "no data" as healthy (B-024).
    Unusual campaign results are DEGRADED: alert, and hold automation.
    """
    if any(
        value is None or (isinstance(value, float) and math.isnan(value))
        for value in (emq_score, freshness_minutes)
    ):
        return SignalHealthStatus.CRITICAL

    # Check critical thresholds
    if any(
        [
            emq_score is not None
            and emq_score < THRESHOLDS["critical"]["emq_score_below"],
            event_loss_pct is not None
            and event_loss_pct > THRESHOLDS["critical"]["event_loss_above"],
            freshness_minutes is not None
            and freshness_minutes > THRESHOLDS["critical"]["freshness_above"],
            api_error_rate is not None
            and api_error_rate > THRESHOLDS["critical"]["api_error_above"],
        ]
    ):
        return SignalHealthStatus.CRITICAL

    # Check degraded thresholds
    if anomalies or any(
        [
            emq_score is not None
            and emq_score < THRESHOLDS["degraded"]["emq_score_below"],
            event_loss_pct is not None
            and event_loss_pct > THRESHOLDS["degraded"]["event_loss_above"],
            freshness_minutes is not None
            and freshness_minutes > THRESHOLDS["degraded"]["freshness_above"],
            api_error_rate is not None
            and api_error_rate > THRESHOLDS["degraded"]["api_error_above"],
        ]
    ):
        return SignalHealthStatus.DEGRADED

    # Check risk thresholds
    if any(
        [
            emq_score is not None and emq_score < THRESHOLDS["risk"]["emq_score_below"],
            event_loss_pct is not None
            and event_loss_pct > THRESHOLDS["risk"]["event_loss_above"],
            freshness_minutes is not None
            and freshness_minutes > THRESHOLDS["risk"]["freshness_above"],
            api_error_rate is not None
            and api_error_rate > THRESHOLDS["risk"]["api_error_above"],
        ]
    ):
        return SignalHealthStatus.RISK

    return SignalHealthStatus.OK


def generate_issues(
    emq_score: Optional[float],
    event_loss_pct: Optional[float],
    freshness_minutes: Optional[int],
    api_error_rate: Optional[float],
    anomalies: Sequence[str] = (),
) -> List[str]:
    """Generate list of issues based on metrics."""
    issues = []

    # Missing core signals block automation; say so rather than stay silent.
    if emq_score is None:
        issues.append("No EMQ measurement collected for this day (automation blocked)")
    if freshness_minutes is None:
        issues.append("No successful ad-account sync recorded (automation blocked)")

    if emq_score is not None and emq_score < 90:
        issues.append(f"EMQ score is {emq_score:.0f}% (below 90% threshold)")

    if event_loss_pct is not None and event_loss_pct > 5:
        issues.append(f"Event loss is {event_loss_pct:.1f}% (above 5% threshold)")

    if freshness_minutes is not None and freshness_minutes > 60:
        issues.append(
            f"Data freshness is {freshness_minutes} minutes (above 60 minute threshold)"
        )

    if api_error_rate is not None and api_error_rate > 2:
        issues.append(f"API error rate is {api_error_rate:.1f}% (above 2% threshold)")

    issues.extend(f"{anomaly} (automation held)" for anomaly in anomalies)

    return issues


def generate_actions(
    emq_score: Optional[float],
    event_loss_pct: Optional[float],
    freshness_minutes: Optional[int],
    api_error_rate: Optional[float],
    platform: str,
    anomalies: Sequence[str] = (),
) -> List[str]:
    """Generate recommended actions based on metrics."""
    actions = []

    if emq_score is None:
        actions.append(f"Collect {platform} EMQ measurements for this account")
    if freshness_minutes is None:
        actions.append(f"Run or repair the {platform} ad-account sync")

    if emq_score is not None and emq_score < 90:
        actions.append(f"Review {platform} pixel/CAPI implementation")
        actions.append("Check event parameter mapping")

    if event_loss_pct is not None and event_loss_pct > 5:
        actions.append("Verify server-side event delivery")
        actions.append("Check for browser tracking blockers")

    if freshness_minutes is not None and freshness_minutes > 60:
        actions.append("Check data pipeline status")
        actions.append("Verify API connection health")

    if api_error_rate is not None and api_error_rate > 2:
        actions.append(f"Review {platform} API credentials")
        actions.append("Check rate limits and quotas")

    if anomalies:
        actions.append(f"Review the unusual {platform} campaign results")

    return actions


async def _rollup_tenant(db: AsyncSession, tid: int, rollup_date: date) -> int:
    """Upsert one tenant's signal-health rows for ``rollup_date``.

    Runs in the caller's transaction; the caller commits or rolls back.
    Returns the number of new rows.
    """
    records_created = 0
    for platform in PLATFORMS:
        # Fetch metrics for this tenant/platform
        # Collected data only; see fetch_platform_metrics (B-047)
        metrics = await fetch_platform_metrics(db, tid, platform, rollup_date)

        if not metrics:
            continue

        anomalies = await find_metric_anomalies(db, tid, platform, rollup_date)

        # Calculate status
        status = determine_status(
            metrics.get("emq_score"),
            metrics.get("event_loss_pct"),
            metrics.get("freshness_minutes"),
            metrics.get("api_error_rate"),
            anomalies=anomalies,
        )

        # Generate issues and actions
        issues = generate_issues(
            metrics.get("emq_score"),
            metrics.get("event_loss_pct"),
            metrics.get("freshness_minutes"),
            metrics.get("api_error_rate"),
            anomalies=anomalies,
        )

        actions = generate_actions(
            metrics.get("emq_score"),
            metrics.get("event_loss_pct"),
            metrics.get("freshness_minutes"),
            metrics.get("api_error_rate"),
            platform,
            anomalies=anomalies,
        )

        # Check if record already exists
        existing = await db.execute(
            select(FactSignalHealthDaily).where(
                and_(
                    FactSignalHealthDaily.tenant_id == tid,
                    FactSignalHealthDaily.date == rollup_date,
                    FactSignalHealthDaily.platform == platform,
                )
            )
        )
        existing_record = existing.scalar_one_or_none()

        import json

        if existing_record:
            # Update existing record
            existing_record.emq_score = metrics.get("emq_score")
            existing_record.event_loss_pct = metrics.get("event_loss_pct")
            existing_record.freshness_minutes = metrics.get("freshness_minutes")
            existing_record.api_error_rate = metrics.get("api_error_rate")
            existing_record.status = status
            existing_record.issues = json.dumps(issues) if issues else None
            existing_record.actions = json.dumps(actions) if actions else None
            existing_record.updated_at = datetime.now(timezone.utc)
        else:
            # Create new record
            record = FactSignalHealthDaily(
                tenant_id=tid,
                date=rollup_date,
                platform=platform,
                emq_score=metrics.get("emq_score"),
                event_loss_pct=metrics.get("event_loss_pct"),
                freshness_minutes=metrics.get("freshness_minutes"),
                api_error_rate=metrics.get("api_error_rate"),
                status=status,
                issues=json.dumps(issues) if issues else None,
                actions=json.dumps(actions) if actions else None,
            )
            db.add(record)
            records_created += 1
    return records_created


# =============================================================================
# Main Task
# =============================================================================


@shared_task(
    name="tasks.signal_health_rollup",
    bind=True,
    max_retries=3,
    default_retry_delay=300,
)
def signal_health_rollup(
    self, tenant_id: Optional[int] = None, target_date: Optional[str] = None
):
    """
    Daily signal health rollup task.

    Collects metrics from platform connections and calculates health status.
    Can run for a specific tenant or all tenants.

    Args:
        tenant_id: Optional tenant ID to process (None = all tenants)
        target_date: Date to process in ISO format (default: yesterday)
    """
    import asyncio

    async def run_rollup():
        from app.db.session import dispose_stale_async_pool

        # Celery tasks run asyncio.run() per invocation; drop pool
        # connections bound to a previous task's event loop first.
        await dispose_stale_async_pool()
        async with async_session_factory() as db:
            try:
                rollup_date = (
                    date.fromisoformat(target_date)
                    if target_date
                    else date.today() - timedelta(days=1)
                )

                logger.info(
                    f"Starting signal health rollup for date={rollup_date}, tenant_id={tenant_id}"
                )

                # Get list of tenants to process
                if tenant_id:
                    tenant_ids = [tenant_id]
                else:
                    # All live tenants. (This previously imported the
                    # nonexistent app.models.tenant module and filtered on
                    # a nonexistent Tenant.is_active column — the
                    # all-tenants path could never have run.)
                    from app.models import Tenant

                    result = await db.execute(
                        select(Tenant.id).where(
                            Tenant.is_deleted == False  # noqa: E712
                        )
                    )
                    tenant_ids = [row[0] for row in result.all()]

                records_created = 0
                # End the tenant-listing transaction so each tenant's work
                # starts a fresh one inside its own RLS scope.
                await db.commit()

                failed: list[int] = []
                for tid in tenant_ids:
                    # One transaction per tenant under that tenant's RLS
                    # context. A failure rolls back that tenant only; the
                    # others still get today's rows.
                    with tenant_scope(tid):
                        try:
                            records_created += await _rollup_tenant(
                                db, tid, rollup_date
                            )
                            await db.commit()
                        except Exception as exc:  # noqa: BLE001 - isolate tenants
                            await db.rollback()
                            failed.append(tid)
                            logger.error(
                                "Signal health rollup failed for tenant %s: %s",
                                tid,
                                type(exc).__name__,
                            )
                logger.info(
                    "Signal health rollup completed: %s records created, %s tenants failed",
                    records_created,
                    len(failed),
                )
                outcome = {
                    "status": "partial" if failed else "success",
                    "date": rollup_date.isoformat(),
                    "records_processed": records_created,
                    "failed_tenants": failed,
                }

            except Exception as e:
                logger.error(f"Signal health rollup failed: {str(e)}")
                await db.rollback()
                raise self.retry(exc=e)

        if failed:
            if tenant_id:
                # Single-tenant run: let Celery retry it (max_retries bounds it).
                raise self.retry(
                    exc=RuntimeError(
                        f"signal health rollup failed for tenant {tenant_id}"
                    )
                )
            # Sweep: retry only the tenants that failed, not everyone.
            for tid in failed:
                signal_health_rollup.apply_async(
                    kwargs={"tenant_id": tid, "target_date": outcome["date"]},
                    countdown=300,
                )
        return outcome

    return asyncio.run(run_rollup())


async def fetch_platform_metrics(
    db: AsyncSession,
    tenant_id: int,
    platform: str,
    target_date: date,
) -> Optional[Dict[str, Any]]:
    """
    Collect one tenant's signal-health metrics for a platform and day (B-047).

    Every value comes from stored, collected data; nothing is defaulted:

    * ``emq_score``: platform Event Match Quality measurements for the day
      (``emq_measurements`` with status ``calculated``), averaged weighted by
      events received.
    * ``freshness_minutes``: minutes since the oldest last sync among enabled
      ad accounts (``tenant_ad_account.last_synced_at``); unknown if any
      enabled account never synced.
    * ``api_error_rate``: failed or rate-limited CAPI deliveries as a share of
      all deliveries that day (``capi_delivery_logs``), in percent.
    * ``event_loss_pct``: events that reached the dead-letter queue that day
      and were not recovered, as a share of all deliveries, in percent.

    A metric with no source data is None. ``determine_status`` treats missing
    EMQ or freshness as CRITICAL, so the gate blocks rather than trusting a
    guess. Returns None when the platform is not connected.
    """
    from app.models.audit_services import EMQMeasurement, EMQStatus
    from app.models.campaign_builder import (
        ConnectionStatus,
        TenantAdAccount,
        TenantPlatformConnection,
    )
    from app.models.capi_delivery import CAPIDeadLetterEntry, CAPIDeliveryLog

    connected = await db.execute(
        select(TenantPlatformConnection.id)
        .where(
            and_(
                TenantPlatformConnection.tenant_id == tenant_id,
                TenantPlatformConnection.platform == platform,
                TenantPlatformConnection.status == ConnectionStatus.CONNECTED.value,
            )
        )
        .limit(1)
    )
    if connected.scalar_one_or_none() is None:
        return None

    day_start = datetime.combine(target_date, datetime.min.time(), tzinfo=timezone.utc)
    day_end = day_start + timedelta(days=1)

    # EMQ: platform-reported measurements, weighted by event volume.
    emq_row = (
        await db.execute(
            select(
                func.sum(EMQMeasurement.overall_score * EMQMeasurement.events_received),
                func.sum(EMQMeasurement.events_received),
                func.avg(EMQMeasurement.overall_score),
            ).where(
                and_(
                    EMQMeasurement.tenant_id == tenant_id,
                    EMQMeasurement.platform == platform,
                    EMQMeasurement.measurement_date == target_date,
                    EMQMeasurement.status == EMQStatus.CALCULATED,
                    EMQMeasurement.overall_score.is_not(None),
                )
            )
        )
    ).one()
    weighted_sum, weight, plain_avg = emq_row
    emq_score: Optional[float] = None
    if weight:
        emq_score = float(weighted_sum) / float(weight)
    elif plain_avg is not None:
        emq_score = float(plain_avg)

    # Freshness: the OLDEST sync among enabled ad accounts, so one fresh
    # account cannot mask a stale one. An enabled account that never synced,
    # or a sync time in the future (clock or data error), makes freshness
    # unknown.
    oldest_synced, never_synced = (
        await db.execute(
            select(
                func.min(TenantAdAccount.last_synced_at),
                func.count(TenantAdAccount.id).filter(
                    TenantAdAccount.last_synced_at.is_(None)
                ),
            ).where(
                and_(
                    TenantAdAccount.tenant_id == tenant_id,
                    TenantAdAccount.platform == platform,
                    TenantAdAccount.is_enabled.is_(True),
                )
            )
        )
    ).one()
    freshness_minutes: Optional[int] = None
    if oldest_synced is not None and not never_synced:
        if oldest_synced.tzinfo is None:
            oldest_synced = oldest_synced.replace(tzinfo=timezone.utc)
        age = datetime.now(timezone.utc) - oldest_synced
        if age >= timedelta(0):
            freshness_minutes = int(age.total_seconds() // 60)

    # CAPI delivery outcomes for the day.
    total, errored = (
        await db.execute(
            select(
                func.count(CAPIDeliveryLog.id),
                func.count(CAPIDeliveryLog.id).filter(
                    CAPIDeliveryLog.status.in_(("failed", "rate_limited"))
                ),
            ).where(
                and_(
                    CAPIDeliveryLog.tenant_id == tenant_id,
                    CAPIDeliveryLog.platform == platform,
                    CAPIDeliveryLog.delivery_time >= day_start,
                    CAPIDeliveryLog.delivery_time < day_end,
                )
            )
        )
    ).one()
    lost = (
        await db.execute(
            select(func.count(CAPIDeadLetterEntry.id)).where(
                and_(
                    CAPIDeadLetterEntry.tenant_id == tenant_id,
                    CAPIDeadLetterEntry.platform == platform,
                    CAPIDeadLetterEntry.first_failure_at >= day_start,
                    CAPIDeadLetterEntry.first_failure_at < day_end,
                    CAPIDeadLetterEntry.status != "recovered",
                )
            )
        )
    ).scalar_one()

    api_error_rate: Optional[float] = None
    event_loss_pct: Optional[float] = None
    if total:
        api_error_rate = errored / total * 100
        event_loss_pct = min(100.0, lost / total * 100)

    return {
        "emq_score": round(emq_score, 1) if emq_score is not None else None,
        "event_loss_pct": (
            round(event_loss_pct, 2) if event_loss_pct is not None else None
        ),
        "freshness_minutes": freshness_minutes,
        "api_error_rate": (
            round(api_error_rate, 2) if api_error_rate is not None else None
        ),
    }


# =============================================================================
# Scheduled Task Registration
# =============================================================================


@shared_task(name="tasks.schedule_signal_health_rollup")
def schedule_signal_health_rollup():
    """
    Scheduled task to trigger signal health rollup for all tenants.
    Should be scheduled to run daily at 2:00 AM UTC.
    """
    return signal_health_rollup.delay()
