# =============================================================================
# Stratum AI - Attribution Variance Daily Rollup Task
# =============================================================================
"""
Celery task for daily attribution variance rollup.
Compares platform-reported metrics with GA4 data to identify discrepancies.
"""

import logging
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from celery import shared_task
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.auth_lookup import live_tenant_ids
from app.db.session import async_session_factory
from app.db.tenant_context import set_current_tenant
from app.models.ga4 import GA4Connection
from app.models.trust_layer import (
    AttributionVarianceStatus,
    FactAttributionVarianceDaily,
)
from app.services.encryption import decrypt_token
from app.services.ga4 import client as google
from app.services.ga4.client import GA4AccessError, GA4Error, PlatformTotals

logger = logging.getLogger(__name__)


# =============================================================================
# Configuration
# =============================================================================

# Variance thresholds for status determination
VARIANCE_THRESHOLDS = {
    "high": 30,  # >30% variance = high
    "moderate": 15,  # 15-30% = moderate
    "minor": 5,  # 5-15% = minor
    # <5% = healthy
}

PLATFORMS = ["meta", "google", "tiktok", "snapchat"]

# GA4 can take a day or two to finish processing a day, and an unfinished day
# looks like missing revenue. Compare only days at least this old, and repeat
# the last few so late data still corrects them.
GA4_SETTLE_DAYS = 2
GA4_RECHECK_DAYS = 3


# =============================================================================
# Helper Functions
# =============================================================================


def determine_variance_status(delta_pct: float) -> AttributionVarianceStatus:
    """
    Determine attribution variance status based on percentage difference.
    """
    abs_delta = abs(delta_pct)

    if abs_delta >= VARIANCE_THRESHOLDS["high"]:
        return AttributionVarianceStatus.HIGH_VARIANCE
    elif abs_delta >= VARIANCE_THRESHOLDS["moderate"]:
        return AttributionVarianceStatus.MODERATE_VARIANCE
    elif abs_delta >= VARIANCE_THRESHOLDS["minor"]:
        return AttributionVarianceStatus.MINOR_VARIANCE
    else:
        return AttributionVarianceStatus.HEALTHY


def calculate_confidence(
    ga4_revenue: float,
    platform_revenue: float,
    ga4_conversions: int,
    platform_conversions: int,
) -> float:
    """
    Calculate confidence score based on data volume and consistency.

    Higher confidence when:
    - Both sources have significant data volume
    - Multiple conversions to validate
    - Revenue and conversion trends align
    """
    # Base confidence from data volume
    min_revenue = min(ga4_revenue, platform_revenue)
    if min_revenue < 100:
        volume_confidence = 0.3
    elif min_revenue < 1000:
        volume_confidence = 0.6
    elif min_revenue < 10000:
        volume_confidence = 0.8
    else:
        volume_confidence = 0.95

    # Conversion count confidence
    min_conversions = min(ga4_conversions, platform_conversions)
    if min_conversions < 5:
        conversion_confidence = 0.4
    elif min_conversions < 20:
        conversion_confidence = 0.7
    elif min_conversions < 100:
        conversion_confidence = 0.85
    else:
        conversion_confidence = 0.95

    # Check if revenue and conversion trends align
    if ga4_conversions > 0 and platform_conversions > 0:
        ga4_aov = ga4_revenue / ga4_conversions
        platform_aov = platform_revenue / platform_conversions
        aov_diff = abs(ga4_aov - platform_aov) / max(ga4_aov, platform_aov, 1) * 100

        if aov_diff < 10:
            trend_confidence = 1.0
        elif aov_diff < 25:
            trend_confidence = 0.8
        else:
            trend_confidence = 0.6
    else:
        trend_confidence = 0.5

    # Weighted average
    confidence = (
        (volume_confidence * 0.4)
        + (conversion_confidence * 0.3)
        + (trend_confidence * 0.3)
    )

    return round(min(confidence, 1.0), 2)


# =============================================================================
# Main Task
# =============================================================================


@shared_task(
    name="tasks.attribution_variance_rollup",
    bind=True,
    max_retries=3,
    default_retry_delay=300,
)
def attribution_variance_rollup(
    self, tenant_id: Optional[int] = None, target_date: Optional[str] = None
):
    """
    Daily attribution variance rollup task.

    Compares platform-reported revenue and conversions with GA4, for tenants
    that connected Google Analytics.

    Args:
        tenant_id: Optional tenant ID to process (None = all tenants)
        target_date: One date in ISO format (default: the last few days that
            GA4 has finished processing)
    """
    import asyncio

    async def run_rollup():
        from app.db.session import dispose_stale_async_pool

        # Celery tasks run asyncio.run() per invocation; drop pool
        # connections bound to a previous task's event loop first.
        await dispose_stale_async_pool()
        async with async_session_factory() as db:
            try:
                today = datetime.now(timezone.utc).date()
                days = (
                    [date.fromisoformat(target_date)]
                    if target_date
                    else [
                        today - timedelta(days=GA4_SETTLE_DAYS + n)
                        for n in range(GA4_RECHECK_DAYS)
                    ]
                )
                logger.info(
                    f"Starting attribution variance rollup for {days[0]}, tenant_id={tenant_id}"
                )

                # Get list of tenants to process (the tenants table has no
                # RLS, so listing them needs no tenant context).
                tenant_ids = [tenant_id] if tenant_id else await live_tenant_ids(db)

                written = 0
                skipped_no_ga4 = 0
                ga4_failures = 0

                for tid in tenant_ids:
                    # RLS: everything below reads and writes this tenant only,
                    # and is committed before moving to the next one.
                    set_current_tenant(tid)
                    connection = (
                        await db.execute(
                            select(GA4Connection).where(
                                GA4Connection.tenant_id == tid,
                                GA4Connection.property_id.is_not(None),
                            )
                        )
                    ).scalar_one_or_none()
                    if connection is None:
                        skipped_no_ga4 += len(PLATFORMS)
                        continue
                    try:
                        written += await _compare_tenant(db, connection, days)
                    except GA4Error as exc:
                        # One customer's Google problem must not stop the rest.
                        ga4_failures += 1
                        connection.last_error = exc.code
                        if isinstance(exc, GA4AccessError):
                            connection.status = "error"
                        logger.warning(
                            f"GA4 collection failed for tenant {tid}: {exc.code}"
                        )
                    await db.commit()

                await db.commit()

                if skipped_no_ga4 and not written:
                    logger.warning(
                        "Attribution variance rollup wrote nothing: no GA4 source "
                        f"for {skipped_no_ga4} tenant-platform pairs (date={days[0]})"
                    )

                logger.info(
                    f"Attribution variance rollup completed: {written} records written"
                )

                return {
                    "status": "success",
                    "date": days[0].isoformat(),
                    "records_processed": written,
                    "skipped_no_ga4_source": skipped_no_ga4,
                    "ga4_failures": ga4_failures,
                }

            except Exception as e:
                logger.error(f"Attribution variance rollup failed: {str(e)}")
                await db.rollback()
                raise self.retry(exc=e)

    async def run_and_close():
        from app.db.session import async_engine

        try:
            return await run_rollup()
        finally:
            # Close this loop's pooled connections while the loop is alive
            # (see _run_async in app/workers/tasks/sync.py).
            await async_engine.dispose()

    return asyncio.run(run_and_close())


async def _compare_tenant(
    db: AsyncSession, connection: GA4Connection, days: List[date]
) -> int:
    """Compare one tenant's days with GA4; returns the number of rows written.

    Raises :class:`GA4Error` when Google cannot be read, writing nothing for
    the day that failed: a guess here would feed the trust score.
    """
    tid = connection.tenant_id
    reported = {day: await fetch_platform_metrics(db, tid, day) for day in days}
    # Do not hold a database transaction open while waiting for Google.
    await db.commit()

    try:
        refresh_token = decrypt_token(connection.refresh_token_encrypted, tid)
    except ValueError as exc:
        raise GA4AccessError("access_revoked") from exc
    access = await google.access_token_from(refresh_token)
    written = 0
    for day in days:
        measured = {
            currency: await google.paid_totals(
                access, connection.property_id, day, currency
            )
            for currency in sorted({m["currency"] for m in reported[day].values()})
        }
        for platform, platform_metrics in reported[day].items():
            ga4 = measured[platform_metrics["currency"]].get(platform)
            if ga4 is None:
                continue  # GA4 cannot see this platform's traffic: not measured
            await _save_comparison(db, tid, day, platform, platform_metrics, ga4)
            written += 1

    connection.status = "connected"
    connection.last_error = None
    connection.last_synced_at = datetime.now(timezone.utc)
    connection.last_synced_date = max(days)
    return written


def _delta_pct(platform_value: float, ga4_value: float) -> float:
    """Difference as a percentage of GA4. GA4 seeing none of what a platform
    reports is a full mismatch, not a match."""
    if ga4_value > 0:
        return (platform_value - ga4_value) / ga4_value * 100
    return 100.0 if platform_value > 0 else 0.0


async def _save_comparison(
    db: AsyncSession,
    tenant_id: int,
    day: date,
    platform: str,
    reported: Dict[str, Any],
    ga4: PlatformTotals,
) -> None:
    """Insert or update the comparison for one platform and day."""
    ga4_revenue = round(ga4.revenue, 2)
    revenue, conversions = reported["revenue"], reported["conversions"]
    revenue_delta_pct = _delta_pct(revenue, ga4_revenue)
    values = {
        "ga4_revenue": ga4_revenue,
        "platform_revenue": revenue,
        "revenue_delta_abs": round(revenue - ga4_revenue, 2),
        "revenue_delta_pct": revenue_delta_pct,
        "ga4_conversions": ga4.conversions,
        "platform_conversions": conversions,
        "conversion_delta_abs": conversions - ga4.conversions,
        "conversion_delta_pct": _delta_pct(conversions, ga4.conversions),
        "confidence": calculate_confidence(
            ga4_revenue, revenue, ga4.conversions, conversions
        ),
        "status": determine_variance_status(revenue_delta_pct),
    }
    record = (
        await db.execute(
            select(FactAttributionVarianceDaily).where(
                and_(
                    FactAttributionVarianceDaily.tenant_id == tenant_id,
                    FactAttributionVarianceDaily.date == day,
                    FactAttributionVarianceDaily.platform == platform,
                )
            )
        )
    ).scalar_one_or_none()
    if record is None:
        db.add(
            FactAttributionVarianceDaily(
                tenant_id=tenant_id, date=day, platform=platform, **values
            )
        )
        return
    for name, value in values.items():
        setattr(record, name, value)


async def fetch_platform_metrics(
    db: AsyncSession, tenant_id: int, target_date: date
) -> Dict[str, Dict[str, Any]]:
    """Platform-reported revenue, conversions and currency for one day.

    A platform with no metrics that day is absent. So is one whose campaigns
    report in several currencies, because their sum means nothing.
    """
    from app.models import Campaign, CampaignMetric

    rows = (
        await db.execute(
            select(
                Campaign.platform,
                Campaign.currency,
                func.coalesce(func.sum(CampaignMetric.revenue_cents), 0),
                func.coalesce(func.sum(CampaignMetric.conversions), 0),
            )
            .join(Campaign, Campaign.id == CampaignMetric.campaign_id)
            .where(
                and_(
                    CampaignMetric.tenant_id == tenant_id,
                    CampaignMetric.date == target_date,
                    Campaign.tenant_id == tenant_id,
                    Campaign.is_deleted == False,  # noqa: E712
                )
            )
            .group_by(Campaign.platform, Campaign.currency)
        )
    ).all()
    result: Dict[str, Dict[str, Any]] = {}
    mixed = set()
    for platform, currency, revenue_cents, conversions in rows:
        name = str(getattr(platform, "value", platform))
        if name not in PLATFORMS:
            continue
        if name in result:
            mixed.add(name)
        result[name] = {
            "revenue": round(int(revenue_cents) / 100, 2),
            "conversions": int(conversions),
            "currency": currency,
        }
    return {name: values for name, values in result.items() if name not in mixed}


# =============================================================================
# Scheduled Task Registration
# =============================================================================


@shared_task(name="tasks.schedule_attribution_variance_rollup")
def schedule_attribution_variance_rollup():
    """
    Scheduled task to trigger attribution variance rollup for all tenants.
    Should be scheduled to run daily at 3:00 AM UTC (after signal health).
    """
    return attribution_variance_rollup.delay()
