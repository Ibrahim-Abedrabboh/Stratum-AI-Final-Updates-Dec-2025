"""Daily KPI rollup and stored forecasts (B-079).

``ForecastingService`` forecasts from ``daily_kpis``, which nothing wrote, so
every forecast came back ``insufficient_data``. This module:

- rolls ``campaign_metrics`` into ``daily_kpis`` for a tenant, one row per day
  for all platforms (``platform`` NULL) and one per platform;
- stores 30-day forecasts for the main metrics at those scopes, replacing a
  same-day run instead of duplicating it;
- deletes daily forecasts generated more than ``FORECAST_RETENTION_DAYS`` ago;
- formats a stored forecast in the shape ``frontend/src/api/pacing.ts``
  expects.

Account- and campaign-level KPIs are not rolled up, so forecasts exist only
per tenant and platform.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any, Optional

from sqlalchemy import and_, delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Campaign, CampaignMetric
from app.models.pacing import DailyKPI, Forecast, TargetMetric
from app.services.pacing.forecasting import ForecastingService

KPI_ROLLUP_DAYS = 60  # matches the forecaster's history window
# The nightly run rolls up a full year so GET /pacing/kpis/daily (which
# allows up to 366 days) reads complete history, not only the last 60 days.
NIGHTLY_KPI_ROLLUP_DAYS = 366
FORECAST_HORIZON_DAYS = 30
FORECAST_RETENTION_DAYS = 90
FORECAST_METRICS = (
    TargetMetric.SPEND,
    TargetMetric.REVENUE,
    TargetMetric.CONVERSIONS,
    TargetMetric.ROAS,
)
FORECAST_TYPE = "daily"
# Advisory-lock namespace for per-tenant rollup/forecast runs.
_LOCK_NAMESPACE = "stratum.forecast_pipeline"


def _kpi_row(
    tenant_id: int,
    day: date,
    platform: Optional[str],
    spend_cents: int,
    revenue_cents: int,
    impressions: int,
    clicks: int,
    conversions: int,
) -> DailyKPI:
    return DailyKPI(
        tenant_id=tenant_id,
        date=day,
        platform=platform,
        account_id=None,
        campaign_id=None,
        spend_cents=spend_cents,
        revenue_cents=revenue_cents,
        impressions=impressions,
        clicks=clicks,
        conversions=conversions,
        ctr=clicks / impressions * 100 if impressions else None,
        cpm_cents=int(spend_cents / impressions * 1000) if impressions else None,
        cpc_cents=int(spend_cents / clicks) if clicks else None,
        cpa_cents=int(spend_cents / conversions) if conversions else None,
        roas=revenue_cents / spend_cents if spend_cents else None,
        day_of_week=day.weekday(),
        is_weekend=day.weekday() >= 5,
    )


async def rollup_daily_kpis(
    db: AsyncSession, tenant_id: int, through: date, days: int = KPI_ROLLUP_DAYS
) -> int:
    """Rebuild the tenant's all-platform and per-platform daily KPI rows.

    Covers ``days`` days ending at ``through``. Only rows this rollup owns
    (no account or campaign) are replaced, so late metric corrections are
    picked up on the next run. Returns the number of rows written.
    """
    # Serialise rollup + forecast runs for this tenant until the transaction
    # ends: the rows replaced below have NULL scope columns, which the unique
    # constraint cannot protect, so overlapping runs would duplicate them.
    await db.execute(
        select(func.pg_advisory_xact_lock(func.hashtext(_LOCK_NAMESPACE), tenant_id))
    )

    start = through - timedelta(days=days - 1)
    platform_col = Campaign.platform
    rows = (
        await db.execute(
            select(
                CampaignMetric.date,
                platform_col,
                func.sum(CampaignMetric.spend_cents),
                func.sum(CampaignMetric.revenue_cents),
                func.sum(CampaignMetric.impressions),
                func.sum(CampaignMetric.clicks),
                func.sum(CampaignMetric.conversions),
            )
            .join(Campaign, Campaign.id == CampaignMetric.campaign_id)
            .where(
                CampaignMetric.tenant_id == tenant_id,
                Campaign.tenant_id == tenant_id,
                CampaignMetric.date >= start,
                CampaignMetric.date <= through,
            )
            .group_by(CampaignMetric.date, platform_col)
        )
    ).all()

    await db.execute(
        delete(DailyKPI).where(
            DailyKPI.tenant_id == tenant_id,
            DailyKPI.date >= start,
            DailyKPI.date <= through,
            DailyKPI.account_id.is_(None),
            DailyKPI.campaign_id.is_(None),
        )
    )

    totals: dict[date, list[int]] = {}
    written = 0
    for day, platform, spend, revenue, impressions, clicks, conversions in rows:
        values = [
            int(spend or 0),
            int(revenue or 0),
            int(impressions or 0),
            int(clicks or 0),
            int(conversions or 0),
        ]
        db.add(
            _kpi_row(tenant_id, day, str(getattr(platform, "value", platform)), *values)
        )
        written += 1
        running = totals.setdefault(day, [0, 0, 0, 0, 0])
        for i, value in enumerate(values):
            running[i] += value

    for day, values in totals.items():
        db.add(_kpi_row(tenant_id, day, None, *values))
        written += 1

    await db.flush()
    return written


# Days of measured forecasts the reported accuracy is averaged over.
ACCURACY_WINDOW_DAYS = 30


def _actual_value(kpi: DailyKPI, metric: Any) -> Optional[float]:
    """The measured value of a forecast metric on a KPI row."""
    key = getattr(metric, "value", metric)
    if key == TargetMetric.SPEND.value:
        return (kpi.spend_cents or 0) / 100
    if key == TargetMetric.REVENUE.value:
        return (kpi.revenue_cents or 0) / 100
    if key == TargetMetric.CONVERSIONS.value:
        return float(kpi.conversions or 0)
    if key == TargetMetric.ROAS.value:
        return kpi.roas
    return None


def _absolute_pct_error(actual: float, forecast: float) -> float:
    """Absolute percentage error for one day, capped at 100.

    A zero actual counts as a full miss unless the forecast was zero too, so
    days with nothing happening cannot drop out of the average; the cap
    keeps one near-zero day from swamping it.
    """
    if actual == 0:
        return 0.0 if forecast == 0 else 100.0
    return min(100.0, abs(actual - forecast) / abs(actual) * 100)


async def score_past_forecasts(db: AsyncSession, tenant_id: int, through: date) -> int:
    """Measure next-day forecasts against the actuals once they exist.

    Only the forecast made on the morning of the day it is for (from data
    through the day before) is scored, so accuracy means one thing: next-day
    accuracy. Covers days inside the KPI rollup window ending at ``through``,
    so corrected actuals are picked up on later runs. A day with no KPI row,
    or no measured value, is left unscored. Returns the rows scored.
    """
    start = through - timedelta(days=KPI_ROLLUP_DAYS - 1)
    pairs = (
        await db.execute(
            select(Forecast, DailyKPI)
            .join(
                DailyKPI,
                and_(
                    DailyKPI.tenant_id == Forecast.tenant_id,
                    DailyKPI.date == Forecast.forecast_for_date,
                    DailyKPI.account_id.is_(None),
                    DailyKPI.campaign_id.is_(None),
                    or_(
                        and_(Forecast.platform.is_(None), DailyKPI.platform.is_(None)),
                        DailyKPI.platform == Forecast.platform,
                    ),
                ),
            )
            .where(
                Forecast.tenant_id == tenant_id,
                Forecast.forecast_type == FORECAST_TYPE,
                Forecast.campaign_id.is_(None),
                Forecast.forecast_for_date >= start,
                Forecast.forecast_for_date <= through,
                Forecast.forecast_date == Forecast.forecast_for_date,
                Forecast.metric_type.in_(FORECAST_METRICS),
            )
        )
    ).all()

    scored = 0
    for forecast, kpi in pairs:
        actual = _actual_value(kpi, forecast.metric_type)
        if actual is None:
            continue
        error = actual - forecast.forecasted_value
        forecast.actual_value = actual
        forecast.error = error
        forecast.error_pct = error / actual * 100 if actual else None
        forecast.mape = _absolute_pct_error(actual, forecast.forecasted_value)
        scored += 1
    return scored


async def _replace_forecast(
    db: AsyncSession,
    tenant_id: int,
    generated_on: date,
    metric: TargetMetric,
    platform: Optional[str],
    result: dict[str, Any],
) -> int:
    """Store one forecast, replacing any from the same day and scope."""
    await db.execute(
        delete(Forecast).where(
            Forecast.tenant_id == tenant_id,
            Forecast.forecast_date == generated_on,
            Forecast.forecast_type == FORECAST_TYPE,
            Forecast.metric_type == metric,
            (
                Forecast.platform.is_(None)
                if platform is None
                else Forecast.platform == platform
            ),
            Forecast.campaign_id.is_(None),
        )
    )
    daily = result.get("daily_forecasts", [])
    for point in daily:
        db.add(
            Forecast(
                tenant_id=tenant_id,
                forecast_date=generated_on,
                forecast_for_date=date.fromisoformat(point["date"]),
                forecast_type=FORECAST_TYPE,
                platform=platform,
                campaign_id=None,
                metric_type=metric,
                forecasted_value=point["point_forecast"],
                confidence_lower=point["lower_bound"],
                confidence_upper=point["upper_bound"],
                confidence_level=ForecastingService.DEFAULT_CONFIDENCE_LEVEL,
                model_type="ewma_dow",
                model_params=result.get("model"),
            )
        )
    return len(daily)


async def generate_forecast(
    db: AsyncSession,
    tenant_id: int,
    metric: TargetMetric,
    platform: Optional[str],
    as_of: date,
    horizon: int = FORECAST_HORIZON_DAYS,
) -> Optional[dict[str, Any]]:
    """Forecast one metric and scope and store it.

    Returns the forecaster's result, or None when history is insufficient
    (nothing is stored then).
    """
    service = ForecastingService(db, tenant_id)
    result = await service.forecast_metric(
        metric=metric, forecast_days=horizon, platform=platform, as_of_date=as_of
    )
    if result.get("status") != "success":
        return None
    await _replace_forecast(
        db, tenant_id, datetime.now(UTC).date(), metric, platform, result
    )
    return result


async def run_tenant_forecasts(db: AsyncSession, tenant_id: int) -> dict[str, int]:
    """Roll up KPIs, store forecasts for every metric and scope, prune old ones.

    History runs through yesterday (UTC), so forecasts start today. The
    caller owns the transaction and commits.
    """
    today = datetime.now(UTC).date()
    as_of = today - timedelta(days=1)

    kpi_rows = await rollup_daily_kpis(
        db, tenant_id, through=as_of, days=NIGHTLY_KPI_ROLLUP_DAYS
    )
    await db.flush()
    scored = await score_past_forecasts(db, tenant_id, through=as_of)

    platforms = (
        (
            await db.execute(
                select(DailyKPI.platform)
                .where(
                    DailyKPI.tenant_id == tenant_id,
                    DailyKPI.platform.is_not(None),
                    DailyKPI.account_id.is_(None),
                    DailyKPI.campaign_id.is_(None),
                )
                .distinct()
            )
        )
        .scalars()
        .all()
    )

    stored = insufficient = 0
    for platform in (None, *platforms):
        for metric in FORECAST_METRICS:
            result = await generate_forecast(db, tenant_id, metric, platform, as_of)
            if result is None:
                insufficient += 1
            else:
                stored += 1

    pruned = await db.execute(
        delete(Forecast).where(
            Forecast.tenant_id == tenant_id,
            Forecast.forecast_type == FORECAST_TYPE,
            Forecast.forecast_date < today - timedelta(days=FORECAST_RETENTION_DAYS),
        )
    )
    return {
        "kpi_rows": kpi_rows,
        "forecast_days_scored": scored,
        "forecasts_stored": stored,
        "insufficient_data": insufficient,
        "forecasts_pruned": int(getattr(pruned, "rowcount", 0) or 0),
    }


async def latest_stored_forecast(
    db: AsyncSession,
    tenant_id: int,
    metric: TargetMetric,
    platform: Optional[str],
    horizon: int,
    target_id: Optional[str] = None,
) -> Optional[dict[str, Any]]:
    """The newest stored forecast for a scope, in the frontend's shape.

    ``predictions`` start at today and cover ``horizon`` days (fewer if the
    stored forecast is shorter). Returns None when nothing is stored.
    """
    today = datetime.now(UTC).date()
    scope = [
        Forecast.tenant_id == tenant_id,
        Forecast.forecast_type == FORECAST_TYPE,
        Forecast.metric_type == metric,
        Forecast.campaign_id.is_(None),
        (
            Forecast.platform.is_(None)
            if platform is None
            else Forecast.platform == platform
        ),
    ]
    generated_on = (
        await db.execute(select(func.max(Forecast.forecast_date)).where(and_(*scope)))
    ).scalar_one_or_none()
    if generated_on is None:
        return None

    points = (
        (
            await db.execute(
                select(Forecast)
                .where(
                    and_(*scope),
                    Forecast.forecast_date == generated_on,
                    Forecast.forecast_for_date >= today,
                )
                .order_by(Forecast.forecast_for_date)
                .limit(horizon)
            )
        )
        .scalars()
        .all()
    )
    if not points:
        return None

    first = points[0]
    level = first.confidence_level or ForecastingService.DEFAULT_CONFIDENCE_LEVEL

    # Next-day accuracy: 100 minus the mean capped absolute percentage error
    # of this scope's measured next-day forecasts in the window (only those
    # are scored); None until any are measured.
    mean_mape = (
        await db.execute(
            select(func.avg(Forecast.mape)).where(
                and_(*scope),
                Forecast.mape.is_not(None),
                Forecast.forecast_for_date
                >= today - timedelta(days=ACCURACY_WINDOW_DAYS),
                Forecast.forecast_for_date < today,
            )
        )
    ).scalar_one_or_none()
    accuracy = (
        round(max(0.0, 100.0 - float(mean_mape)), 1) if mean_mape is not None else None
    )
    return {
        "id": str(first.id),
        "tenantId": tenant_id,
        "targetId": target_id,
        "metricType": getattr(metric, "value", metric),
        "platform": platform,
        "campaignId": None,
        "forecastDate": generated_on.isoformat(),
        "generatedAt": first.created_at.isoformat() if first.created_at else None,
        "horizon": len(points),
        "predictions": [
            {
                "date": p.forecast_for_date.isoformat(),
                "predicted": p.forecasted_value,
                "lowerBound": p.confidence_lower,
                "upperBound": p.confidence_upper,
                "confidencePct": round((p.confidence_level or level) * 100),
            }
            for p in points
        ],
        "modelType": first.model_type,
        "accuracy": accuracy,
        "confidenceLevel": level,
    }
