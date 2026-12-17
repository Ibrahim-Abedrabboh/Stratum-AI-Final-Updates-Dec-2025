# =============================================================================
# Stratum AI - Daily Scoring Tasks
# =============================================================================
"""
Nightly campaign scores (B-079).

For every live tenant, each campaign's metrics for the score day (yesterday,
UTC) are compared with its daily average over the 7 days before. The result
of ``scaling_score`` (score, action, deltas, penalties, recommendations) and
the 0-100 campaign health score are stored in ``fact_scaling_scores``, one
row per tenant, day and campaign. The Command Center reads these rows.

Campaigns with fewer than ``MIN_BASELINE_DAYS`` days of history in the
baseline window are not scored: a comparison against one or two days would
look precise without being meaningful.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Any, Optional

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError

from app.analytics.logic.scoring import scaling_score
from app.analytics.logic.types import (
    BaselineMetrics,
    EntityLevel,
    EntityMetrics,
    Platform,
)
from app.db.auth_lookup import live_tenant_ids_sync
from app.db.session import SyncSessionLocal
from app.db.tenant_context import tenant_scope
from app.ml.roas_optimizer import PLATFORM_ROAS_TARGETS, campaign_health_score
from app.models import Campaign, CampaignMetric, FactScalingScore
from app.workers.locks import with_distributed_lock
from app.workers.tasks.helpers import publish_event

logger = get_task_logger(__name__)

BASELINE_DAYS = 7
MIN_BASELINE_DAYS = 3

# Campaign platform value -> scoring Platform (the scoring enum calls
# Snapchat "snap").
_SCORING_PLATFORM = {
    "meta": Platform.META,
    "google": Platform.GOOGLE,
    "tiktok": Platform.TIKTOK,
    "snapchat": Platform.SNAP,
    "linkedin": Platform.LINKEDIN,
}


def _ratios(
    spend: float, revenue: float, impressions: float, clicks: float, conv: float
) -> dict[str, float]:
    """Derived rates (CTR and CVR in percent, as elsewhere in scoring)."""
    return {
        "roas": revenue / spend if spend > 0 else 0.0,
        "cpa": spend / conv if conv > 0 else 0.0,
        "ctr": clicks / impressions * 100 if impressions > 0 else 0.0,
        "cvr": conv / clicks * 100 if clicks > 0 else 0.0,
    }


def _score_tenant(db: Any, tenant_id: int, day: date) -> int:
    """Score and store one tenant's campaigns for ``day``; return the count."""
    start = day - timedelta(days=BASELINE_DAYS)

    baselines = {
        row.campaign_id: row
        for row in db.execute(
            select(
                CampaignMetric.campaign_id,
                func.count().label("days"),
                func.sum(CampaignMetric.spend_cents).label("spend_cents"),
                func.sum(CampaignMetric.revenue_cents).label("revenue_cents"),
                func.sum(CampaignMetric.impressions).label("impressions"),
                func.sum(CampaignMetric.clicks).label("clicks"),
                func.sum(CampaignMetric.conversions).label("conversions"),
            )
            .where(
                CampaignMetric.tenant_id == tenant_id,
                CampaignMetric.date >= start,
                CampaignMetric.date < day,
            )
            .group_by(CampaignMetric.campaign_id)
            .having(func.count() >= MIN_BASELINE_DAYS)
        )
    }

    todays = db.execute(
        select(Campaign, CampaignMetric)
        .join(CampaignMetric, CampaignMetric.campaign_id == Campaign.id)
        .where(
            Campaign.tenant_id == tenant_id,
            Campaign.is_deleted == False,  # noqa: E712
            CampaignMetric.tenant_id == tenant_id,
            CampaignMetric.date == day,
        )
    ).all()

    rows: list[dict[str, Any]] = []
    for campaign, metric in todays:
        base = baselines.get(campaign.id)
        platform_value = getattr(campaign.platform, "value", campaign.platform)
        scoring_platform = _SCORING_PLATFORM.get(str(platform_value))
        if base is None or scoring_platform is None:
            continue

        spend = (metric.spend_cents or 0) / 100
        revenue = (metric.revenue_cents or 0) / 100
        today_rates = _ratios(
            spend,
            revenue,
            metric.impressions or 0,
            metric.clicks or 0,
            metric.conversions or 0,
        )
        n = base.days
        b_spend = (base.spend_cents or 0) / 100 / n
        b_revenue = (base.revenue_cents or 0) / 100 / n
        b_impr = (base.impressions or 0) / n
        b_clicks = (base.clicks or 0) / n
        b_conv = (base.conversions or 0) / n

        result = scaling_score(
            EntityMetrics(
                entity_id=str(campaign.id),
                entity_name=campaign.name,
                entity_level=EntityLevel.CAMPAIGN,
                platform=scoring_platform,
                date=datetime(day.year, day.month, day.day, tzinfo=UTC),
                spend=spend,
                impressions=metric.impressions or 0,
                clicks=metric.clicks or 0,
                conversions=metric.conversions or 0,
                revenue=revenue,
                **today_rates,
            ),
            BaselineMetrics(
                spend=b_spend,
                impressions=int(b_impr),
                clicks=int(b_clicks),
                conversions=int(b_conv),
                revenue=b_revenue,
                **_ratios(b_spend, b_revenue, b_impr, b_clicks, b_conv),
            ),
        )
        health = campaign_health_score(
            {**today_rates, "spend": spend, "conversions": metric.conversions or 0},
            PLATFORM_ROAS_TARGETS.get(
                str(platform_value), PLATFORM_ROAS_TARGETS["meta"]
            ),
        )
        rows.append(
            {
                "tenant_id": tenant_id,
                "date": day,
                "platform": str(platform_value),
                "entity_level": EntityLevel.CAMPAIGN.value,
                "entity_id": str(campaign.id),
                "entity_name": campaign.name,
                "score": result.score,
                "action": getattr(result.action, "value", result.action),
                "roas_delta": result.roas_delta,
                "cpa_delta": result.cpa_delta,
                "cvr_delta": result.cvr_delta,
                "ctr_delta": result.ctr_delta,
                "freq_penalty": result.freq_penalty,
                "emq_penalty": result.emq_penalty,
                "vol_penalty": result.vol_penalty,
                "health_score": health,
                "recommendations": list(result.recommendations),
                "computed_at": datetime.now(UTC),
            }
        )

    if rows:
        stmt = insert(FactScalingScore).values(rows)
        update_cols = {
            c: stmt.excluded[c]
            for c in rows[0]
            if c not in ("tenant_id", "date", "entity_level", "entity_id")
        }
        db.execute(
            stmt.on_conflict_do_update(
                index_elements=["tenant_id", "date", "entity_level", "entity_id"],
                set_=update_cols,
            )
        )
    return len(rows)


# Explicit name: the beat schedule references this exact task name.
@shared_task(name="app.workers.tasks.calculate_daily_scores")
@with_distributed_lock(timeout=1800)
def calculate_daily_scores(score_date: Optional[str] = None) -> dict[str, Any]:
    """Score every live tenant's campaigns for one day (default: yesterday).

    Each tenant is committed in its own transaction under its RLS scope; a
    failing tenant is rolled back, logged and reported without stopping the
    others. Re-running a day updates its rows in place.
    """
    day = (
        date.fromisoformat(score_date)
        if score_date
        else datetime.now(UTC).date() - timedelta(days=1)
    )
    total = 0
    failed: list[int] = []

    with SyncSessionLocal() as db:
        # The tenants table has no RLS, so listing needs no scope.
        tenant_ids = live_tenant_ids_sync(db)
        db.commit()

        for tenant_id in tenant_ids:
            try:
                with tenant_scope(tenant_id):
                    scored = _score_tenant(db, tenant_id, day)
                    db.commit()
            except SQLAlchemyError as exc:
                db.rollback()
                failed.append(tenant_id)
                logger.error(f"Daily scores failed for tenant {tenant_id}: {exc}")
                continue
            total += scored
            if scored:
                publish_event(
                    tenant_id,
                    "scores_updated",
                    {"date": day.isoformat(), "campaigns_scored": scored},
                )

    logger.info(f"Scored {total} campaigns for {day} ({len(failed)} tenants failed)")
    return {
        "date": day.isoformat(),
        "campaigns_scored": total,
        "tenants_failed": failed,
    }
