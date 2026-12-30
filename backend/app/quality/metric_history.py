# =============================================================================
# Stratum AI - Campaign metric history
# =============================================================================
"""Daily campaign results, and whether the latest complete day is unusual.

Shared by the trust gate panel and the nightly rollup, so both judge a day
against the same history.
"""

from collections.abc import Iterable
from datetime import UTC, date, datetime, timedelta
from typing import Optional
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Campaign, CampaignMetric
from app.models.campaign_builder import TenantAdAccount
from app.stratum.core.signal_health import SignalHealthCalculator

# Days of campaign metrics a day is compared with.
ANOMALY_HISTORY_DAYS = 28

# The last timezone to finish a day. Used when an account's zone is unreadable,
# so an unfinished day is never taken for a complete one.
_LAST_TIMEZONE = "Etc/GMT+12"


def split_daily_metrics(
    day_rows: Iterable[tuple[date, int, int, int]], as_of: date
) -> tuple[Optional[dict[str, float]], list[dict[str, float]]]:
    """Split (date, spend cents, conversions, revenue cents) rows into the
    ``as_of`` day and the days before it, in the calculator's format.

    CPA and ROAS are left out on days when they are undefined, so a day with
    no conversions or no spend is not read as a zero.
    """
    current: Optional[dict[str, float]] = None
    history: list[dict[str, float]] = []
    for day, spend_cents, conversions, revenue_cents in day_rows:
        metrics = {"spend": spend_cents / 100, "conversions": float(conversions)}
        if conversions:
            metrics["cpa"] = spend_cents / 100 / conversions
        if spend_cents:
            metrics["roas"] = revenue_cents / spend_cents
        if day == as_of:
            current = metrics
        elif day < as_of:
            history.append(metrics)
    return current, history


async def load_metric_history(
    db: AsyncSession, tenant_id: int, as_of: date, platform: Optional[str] = None
) -> tuple[Optional[dict[str, float]], list[dict[str, float]]]:
    """Return a tenant's ``as_of`` totals and the days before it.

    Args:
        db: Session in the tenant's context
        tenant_id: Tenant to read
        as_of: Day to judge
        platform: Limit to one platform; all platforms together when omitted
    """
    query = (
        select(
            CampaignMetric.date,
            func.sum(CampaignMetric.spend_cents),
            func.sum(CampaignMetric.conversions),
            func.sum(CampaignMetric.revenue_cents),
        )
        .join(Campaign, Campaign.id == CampaignMetric.campaign_id)
        .where(
            CampaignMetric.tenant_id == tenant_id,
            CampaignMetric.date >= as_of - timedelta(days=ANOMALY_HISTORY_DAYS),
            CampaignMetric.date <= as_of,
            Campaign.tenant_id == tenant_id,
            Campaign.is_deleted.is_(False),
        )
        .group_by(CampaignMetric.date)
    )
    if platform is not None:
        query = query.where(Campaign.platform == platform)
    rows = (await db.execute(query)).all()
    return split_daily_metrics([tuple(row) for row in rows], as_of)


def last_complete_day(synced_at: datetime, timezone: str) -> date:
    """Return the last day that had ended for an account when it last synced.

    Platforms report days in the account's own timezone. At the 02:00 UTC
    rollup, yesterday is still running in the Americas, and its partial totals
    would look like a collapse.
    """
    try:
        zone = ZoneInfo(timezone)
    except (KeyError, ValueError, OSError):
        zone = ZoneInfo(_LAST_TIMEZONE)
    if synced_at.tzinfo is None:
        synced_at = synced_at.replace(tzinfo=UTC)
    return synced_at.astimezone(zone).date() - timedelta(days=1)


async def find_metric_anomalies(
    db: AsyncSession, tenant_id: int, platform: str, rollup_date: date
) -> list[str]:
    """Describe what is unusual about a platform's last complete day.

    Judges the latest day up to ``rollup_date`` that every enabled account has
    completed. Returns nothing when results are ordinary or there is too little
    history to tell. Missing syncs are the freshness check's job.
    """
    accounts = (
        await db.execute(
            select(TenantAdAccount.last_synced_at, TenantAdAccount.timezone).where(
                TenantAdAccount.tenant_id == tenant_id,
                TenantAdAccount.platform == platform,
                TenantAdAccount.is_enabled.is_(True),
                TenantAdAccount.last_synced_at.is_not(None),
            )
        )
    ).all()
    if not accounts:
        return []

    as_of = min(
        rollup_date,
        *(last_complete_day(synced_at, zone) for synced_at, zone in accounts),
    )
    current, history = await load_metric_history(db, tenant_id, as_of, platform)
    return SignalHealthCalculator().find_anomalies(current, history)
