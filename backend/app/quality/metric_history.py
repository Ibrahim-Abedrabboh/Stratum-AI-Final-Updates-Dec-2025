# =============================================================================
# Stratum AI - Campaign metric history
# =============================================================================
"""Daily campaign results, and whether the latest complete day is unusual.

Shared by the trust gate panel and the nightly rollup, so both judge a day
against the same history.
"""

import json
from collections.abc import Iterable
from datetime import UTC, date, datetime, time, timedelta
from math import prod
from typing import Any, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.autopilot.service import ActionStatus, ActionType
from app.models import Campaign, CampaignMetric
from app.models.campaign_builder import TenantAdAccount
from app.models.trust_layer import FactActionsQueue
from app.stratum.core.signal_health import SignalHealthCalculator

# Days of campaign metrics a day is compared with.
ANOMALY_HISTORY_DAYS = 28

# The last timezone to finish a day. Used when an account's zone is unreadable,
# so an unfinished day is never taken for a complete one.
_LAST_TIMEZONE = "Etc/GMT+12"

# Where each platform's executor records the new daily budget, and how many of
# its units make one unit of the action's ``amount``.
_BUDGET_FIELDS = {
    "meta": ("daily_budget", 100),
    "google": ("budget_micros", 1_000_000),
    "tiktok": ("budget", 1),
    "snapchat": ("daily_budget_micro", 1_000_000),
}

_BUDGET_ACTIONS = {
    ActionType.BUDGET_INCREASE.value: 1,
    ActionType.BUDGET_DECREASE.value: -1,
}


def split_daily_metrics(
    day_rows: Iterable[tuple[date, float, float, float]], as_of: date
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


def budget_factor(
    platform: str, action_type: str, after_value: Any, details: Any
) -> Optional[float]:
    """Return the new budget as a multiple of the old one, from an applied action.

    A paused campaign is 0. Returns None when the record cannot say, so an
    unclear change never explains a result away.
    """
    if action_type == ActionType.PAUSE_CAMPAIGN.value:
        return 0.0
    if action_type not in _BUDGET_ACTIONS or platform not in _BUDGET_FIELDS:
        return None
    field, units = _BUDGET_FIELDS[platform]
    try:
        after = float(after_value[field])
        change = float(details["amount"]) * units * _BUDGET_ACTIONS[action_type]
    except (KeyError, TypeError, ValueError):
        return None
    before = after - change
    if after < 0 or before <= 0:
        return None
    return after / before


async def _own_budget_changes(
    db: AsyncSession, tenant_id: int, platform: str, as_of: date
) -> dict[str, list[tuple[date, float]]]:
    """Return the (day, factor) budget changes we applied, by campaign.

    Covers the comparison window up to ``as_of``. Ad set and creative changes
    are left out: their share of the campaign is not known.
    """
    window_start = datetime.combine(
        as_of - timedelta(days=ANOMALY_HISTORY_DAYS), time.min, UTC
    )
    rows = await db.execute(
        select(
            FactActionsQueue.entity_id,
            FactActionsQueue.action_type,
            FactActionsQueue.after_value,
            FactActionsQueue.action_json,
            FactActionsQueue.applied_at,
        )
        .where(
            FactActionsQueue.tenant_id == tenant_id,
            FactActionsQueue.platform == platform,
            FactActionsQueue.entity_type == "campaign",
            FactActionsQueue.status == ActionStatus.APPLIED.value,
            FactActionsQueue.applied_at >= window_start,
            FactActionsQueue.applied_at
            < datetime.combine(as_of + timedelta(days=1), time.min, UTC),
        )
        .order_by(FactActionsQueue.applied_at)
    )
    changes: dict[str, list[tuple[date, float]]] = {}
    for entity_id, action_type, after_value, action_json, applied_at in rows:
        try:
            after = json.loads(after_value or "null")
            details = json.loads(action_json or "null")
        except ValueError:
            continue
        if action_type == ActionType.ENABLE_CAMPAIGN.value:
            # Running again, so an earlier pause no longer explains anything.
            changes[entity_id] = [c for c in changes.get(entity_id, []) if c[1]]
            continue
        factor = budget_factor(platform, action_type, after, details)
        if factor is not None:
            day = applied_at.astimezone(UTC).date()
            changes.setdefault(entity_id, []).append((day, factor))
    return changes


async def _load_expected_history(
    db: AsyncSession, tenant_id: int, as_of: date, platform: str
) -> Optional[list[dict[str, float]]]:
    """Return the days before ``as_of`` as if our budget changes had applied.

    Each campaign's days before a change are scaled by it. Returns None when
    we changed nothing.
    """
    changes = await _own_budget_changes(db, tenant_id, platform, as_of)
    if not changes:
        return None
    query = (
        select(
            CampaignMetric.date,
            Campaign.external_id,
            CampaignMetric.spend_cents,
            CampaignMetric.conversions,
            CampaignMetric.revenue_cents,
        )
        .join(Campaign, Campaign.id == CampaignMetric.campaign_id)
        .where(
            CampaignMetric.tenant_id == tenant_id,
            CampaignMetric.date >= as_of - timedelta(days=ANOMALY_HISTORY_DAYS),
            CampaignMetric.date <= as_of,
            Campaign.tenant_id == tenant_id,
            Campaign.platform == platform,
            Campaign.is_deleted.is_(False),
        )
    )
    rows = (await db.execute(query)).all()

    # A campaign that still spends was resumed outside Stratum, so an earlier
    # pause must not hide what it does now.
    for day, external_id, spend_cents, *_ in rows:
        if day == as_of and spend_cents and external_id in changes:
            changes[external_id] = [
                (changed, factor)
                for changed, factor in changes[external_id]
                if factor or changed == as_of
            ]

    totals: dict[date, list[float]] = {}
    for day, external_id, *values in rows:
        scale = prod(
            factor for changed, factor in changes.get(external_id, []) if day < changed
        )
        day_total = totals.setdefault(day, [0.0, 0.0, 0.0])
        for index, value in enumerate(values):
            day_total[index] += (value or 0) * scale
    _, expected = split_daily_metrics(
        [(day, spend, conv, rev) for day, (spend, conv, rev) in totals.items()], as_of
    )
    return expected


async def find_metric_anomalies(
    db: AsyncSession, tenant_id: int, platform: str, rollup_date: date
) -> list[str]:
    """Describe what is unusual about a platform's last complete day.

    Judges the latest day up to ``rollup_date`` that every enabled account has
    completed. Returns nothing when results are ordinary, when our own budget
    changes explain them, or when there is too little history to tell. Missing
    syncs are the freshness check's job.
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
    expected = await _load_expected_history(db, tenant_id, as_of, platform)
    return SignalHealthCalculator().find_anomalies(current, history, expected)
