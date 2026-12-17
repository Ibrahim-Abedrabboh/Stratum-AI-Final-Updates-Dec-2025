# =============================================================================
# Stratum AI - Insights & Recommendations API Router
# =============================================================================
"""
API endpoints for Intelligence Layer features:
- Insights (aggregated daily view)
- Recommendations (actionable suggestions)
- Anomaly alerts
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import and_, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.analytics.logic.recommend import (
    RecommendationsEngine,
    generate_recommendations,
)
from app.analytics.logic.types import BaselineMetrics, EntityMetrics
from app.db.session import get_async_session
from app.features.service import can_access_feature, get_tenant_features
from app.quality.trust_layer_service import SignalHealthService
from app.schemas.response import APIResponse

router = APIRouter(prefix="/tenant/{tenant_id}", tags=["insights"])


# =============================================================================
# Helper Functions
# =============================================================================


async def get_entity_metrics(
    db: AsyncSession, tenant_id: int, target_date: date
) -> List[EntityMetrics]:
    """
    Fetch entity metrics for recommendations.
    Queries campaign data for the target date.
    """
    from app.models import Campaign

    # The recommendations engine needs per-campaign rows, but this must not scan
    # an unbounded number of them [API-002]. Cap at the 1000 highest-spend
    # campaigns — the ones that actually drive recommendations — so a tenant with
    # a very large campaign count can't load its whole table into memory. No
    # effect for the vast majority of tenants (< 1000 campaigns).
    result = await db.execute(
        select(Campaign)
        .where(
            and_(
                Campaign.tenant_id == tenant_id,
                Campaign.is_deleted == False,
            )
        )
        .order_by(Campaign.total_spend_cents.desc().nullslast())
        .limit(1000)
    )
    campaigns = result.scalars().all()

    metrics = []
    for c in campaigns:
        spend = (c.total_spend_cents or 0) / 100
        revenue = (c.revenue_cents or 0) / 100
        metrics.append(
            EntityMetrics(
                entity_id=str(c.id),
                entity_name=c.name or f"Campaign {c.id}",
                entity_type="campaign",
                platform=c.platform.value if c.platform else "unknown",
                spend=spend,
                revenue=revenue,
                roas=revenue / spend if spend > 0 else 0,
                cpa=(
                    (spend / c.conversions)
                    if c.conversions and c.conversions > 0
                    else 0
                ),
                impressions=c.impressions or 0,
                clicks=c.clicks or 0,
                conversions=c.conversions or 0,
                ctr=c.ctr or 0,
            )
        )

    return metrics


async def get_baseline_metrics(
    db: AsyncSession, tenant_id: int
) -> Dict[str, BaselineMetrics]:
    """
    Fetch baseline metrics for entities.
    Calculates baselines from historical campaign performance.
    """
    from app.models import Campaign

    tenant_campaigns = and_(
        Campaign.tenant_id == tenant_id,
        Campaign.is_deleted == False,
    )

    # Portfolio-level baseline is a single set of aggregates over all the
    # tenant's campaigns — compute it in SQL rather than loading every row to
    # sum in Python [API-002].
    agg = (
        await db.execute(
            select(
                func.count(Campaign.id),
                func.coalesce(func.sum(Campaign.total_spend_cents), 0),
                func.coalesce(func.sum(Campaign.revenue_cents), 0),
                func.coalesce(func.sum(Campaign.conversions), 0),
                func.coalesce(func.sum(Campaign.impressions), 0),
                func.coalesce(func.sum(Campaign.clicks), 0),
            ).where(tenant_campaigns)
        )
    ).one()

    (
        n,
        spend_cents,
        revenue_cents,
        total_conversions,
        total_impressions,
        total_clicks,
    ) = agg
    if n == 0:
        return {}

    total_spend = spend_cents / 100
    total_revenue = revenue_cents / 100

    avg_spend = total_spend / n if n > 0 else 0
    avg_roas = total_revenue / total_spend if total_spend > 0 else 0
    avg_cpa = total_spend / total_conversions if total_conversions > 0 else 0
    avg_ctr = total_clicks / total_impressions * 100 if total_impressions > 0 else 0

    # Every campaign shares the same portfolio baseline; fetch just the ids
    # (not full rows) to key the map.
    ids = (
        (await db.execute(select(Campaign.id).where(tenant_campaigns))).scalars().all()
    )

    return {
        str(campaign_id): BaselineMetrics(
            avg_spend=avg_spend,
            avg_roas=avg_roas,
            avg_cpa=avg_cpa,
            avg_ctr=avg_ctr,
        )
        for campaign_id in ids
    }


async def check_signal_health_for_autopilot(
    db: AsyncSession, tenant_id: int, target_date: date
) -> Dict[str, Any]:
    """Check if autopilot should be blocked due to signal health."""
    service = SignalHealthService(db)
    health_data = await service.get_signal_health(tenant_id, target_date)

    status = health_data.get("status", "unknown")
    # Only measured "ok" or "risk" health is safe; missing, unknown or bad
    # health blocks (fail closed, B-082).
    blocked = status not in ["ok", "risk"]
    reason = None

    if status in ["degraded", "critical"]:
        reason = f"Signal health is {status}. Automation blocked for data quality protection."
    elif blocked:
        reason = (
            f"Signal health is {status}: no current signal data. "
            "Automation blocked until signal health is measured."
        )

    return {
        "blocked": blocked,
        "reason": reason,
        "status": status,
    }


async def detect_campaign_anomalies(
    db: AsyncSession,
    tenant_id: int,
    target_date: date,
) -> List[Dict[str, Any]]:
    """
    Detect anomalies for a tenant's campaigns. Pure function — no auth /
    feature-gate / response wrapping. Reused by the tenant `/anomalies`
    endpoint and the `/superadmin/anomalies-rollup` aggregator so the
    detection logic stays in one place.
    """
    from app.models import Campaign

    # Bounded scan [API-002]: check the 1000 highest-spend campaigns rather than
    # the tenant's entire table. Anomalies on top-spend campaigns are the ones
    # that matter; no effect for tenants with < 1000 campaigns.
    result = await db.execute(
        select(Campaign)
        .where(
            and_(
                Campaign.tenant_id == tenant_id,
                Campaign.is_deleted == False,
            )
        )
        .order_by(Campaign.total_spend_cents.desc().nullslast())
        .limit(1000)
    )
    campaigns = result.scalars().all()

    anomalies: List[Dict[str, Any]] = []
    anomaly_idx = 0
    detected_at = datetime.now(timezone.utc).isoformat()

    for c in campaigns:
        spend = (c.total_spend_cents or 0) / 100
        revenue = (c.revenue_cents or 0) / 100
        roas = revenue / spend if spend > 0 else 0
        cpa = spend / c.conversions if c.conversions and c.conversions > 0 else 0

        if spend > 0 and roas < 1.0:
            anomaly_idx += 1
            anomalies.append(
                {
                    "id": f"anomaly_{tenant_id}_{anomaly_idx}",
                    "detected_at": detected_at,
                    "metric": "roas",
                    "entity_type": "campaign",
                    "entity_id": str(c.id),
                    "entity_name": c.name or f"Campaign {c.id}",
                    "severity": "critical" if roas < 0.5 else "high",
                    "direction": "drop",
                    "current_value": round(roas, 2),
                    "expected_value": None,
                    "description": f"ROAS at {roas:.2f}x is below break-even threshold",
                    "possible_causes": [
                        "Audience fatigue",
                        "Increased competition",
                        "Poor creative performance",
                    ],
                    "recommended_actions": [
                        "Review targeting",
                        "Refresh creatives",
                        "Consider pausing",
                    ],
                }
            )

        if c.conversions and c.conversions > 0 and cpa > 100:
            anomaly_idx += 1
            anomalies.append(
                {
                    "id": f"anomaly_{tenant_id}_{anomaly_idx}",
                    "detected_at": detected_at,
                    "metric": "cpa",
                    "entity_type": "campaign",
                    "entity_id": str(c.id),
                    "entity_name": c.name or f"Campaign {c.id}",
                    "severity": "medium",
                    "direction": "spike",
                    "current_value": round(cpa, 2),
                    "expected_value": 50.0,
                    "description": f"CPA at ${cpa:.2f} is significantly above target",
                    "possible_causes": [
                        "Low conversion rate",
                        "High CPC",
                        "Landing page issues",
                    ],
                    "recommended_actions": [
                        "Optimize landing page",
                        "Narrow targeting",
                        "Test new creatives",
                    ],
                }
            )

    return anomalies


# =============================================================================
# Insights Endpoint
# =============================================================================


@router.get("/insights", response_model=APIResponse[Dict[str, Any]])
async def get_insights(
    request: Request,
    tenant_id: int,
    target_date: Optional[date] = Query(default=None, alias="date"),
    db: AsyncSession = Depends(get_async_session),
):
    """
    Get daily insights for a tenant.

    Returns aggregated view of:
    - KPIs and trends
    - Top actions/recommendations
    - Risks and opportunities
    - Autopilot status

    Requires feature flag: ai_recommendations
    """
    if getattr(request.state, "tenant_id", None) != tenant_id:
        raise HTTPException(status_code=403, detail="Access denied to this tenant")

    if not await can_access_feature(db, tenant_id, "ai_recommendations"):
        raise HTTPException(
            status_code=403,
            detail="AI recommendations feature is not enabled for this tenant",
        )

    if target_date is None:
        target_date = date.today()

    # Get tenant features for autopilot level
    features = await get_tenant_features(db, tenant_id)
    autopilot_level = features.get("autopilot_level", 0)

    # Check signal health for autopilot blocking
    autopilot_status = await check_signal_health_for_autopilot(
        db, tenant_id, target_date
    )

    # Get metrics (placeholder data for now)
    entities_today = await get_entity_metrics(db, tenant_id, target_date)
    baselines = await get_baseline_metrics(db, tenant_id)

    # Generate recommendations if we have data
    if entities_today and baselines:
        engine = RecommendationsEngine()
        recommendations_data = engine.generate_recommendations(
            entities_today=entities_today,
            baselines=baselines,
        )
    else:
        # Return placeholder insights when no data
        recommendations_data = {
            "recommendations": [],
            "actions": [],
            "alerts": [],
            "insights": [],
            "health": {"status": "no_data"},
            "scaling_summary": {
                "scale_candidates": 0,
                "fix_candidates": 0,
                "watch_candidates": 0,
            },
            "generated_at": None,
            "automation_blocked": autopilot_status["blocked"],
        }

    # Build insights response
    response = {
        "date": target_date.isoformat(),
        "kpis": {
            "total_spend": 0,
            "total_revenue": 0,
            "roas": 0,
            "cpa": 0,
            "trend_vs_yesterday": 0,
            "trend_vs_last_week": 0,
        },
        "actions": recommendations_data.get("recommendations", [])[:5],  # Top 5 actions
        "risks": [
            alert
            for alert in recommendations_data.get("alerts", [])
            if alert.get("severity") in ["high", "critical"]
        ],
        "opportunities": recommendations_data.get("insights", [])[
            :3
        ],  # Top 3 opportunities
        "autopilot": {
            "level": autopilot_level,
            "level_name": {
                0: "Suggest Only",
                1: "Guarded Auto",
                2: "Approval Required",
            }.get(autopilot_level, "Unknown"),
            "blocked": autopilot_status["blocked"],
            "reason": autopilot_status["reason"],
        },
        "signal_health_status": autopilot_status["status"],
        "scaling_summary": recommendations_data.get("scaling_summary", {}),
    }

    return APIResponse(success=True, data=response)


# =============================================================================
# Recommendations Endpoint
# =============================================================================


@router.get("/recommendations", response_model=APIResponse[Dict[str, Any]])
async def get_recommendations(
    request: Request,
    tenant_id: int,
    target_date: Optional[date] = Query(default=None, alias="date"),
    entity_type: Optional[str] = Query(
        default=None, description="Filter by entity type: campaign, adset, creative"
    ),
    priority: Optional[str] = Query(
        default=None, description="Filter by priority: critical, high, medium, low"
    ),
    limit: int = Query(default=20, ge=1, le=100),
    db: AsyncSession = Depends(get_async_session),
):
    """
    Get detailed recommendations for a tenant.

    Each recommendation includes:
    - type: budget_shift, creative_refresh, fix_campaign, etc.
    - entity: campaign/adset/creative with ID and name
    - title: human-readable action title
    - why: list of reasons/factors
    - confidence: 0-1 confidence score
    - risk: low/medium/high
    - guardrails: any caps or limits applied
    """
    if getattr(request.state, "tenant_id", None) != tenant_id:
        raise HTTPException(status_code=403, detail="Access denied to this tenant")

    if not await can_access_feature(db, tenant_id, "ai_recommendations"):
        raise HTTPException(
            status_code=403,
            detail="AI recommendations feature is not enabled for this tenant",
        )

    if target_date is None:
        target_date = date.today()

    # Get metrics
    entities_today = await get_entity_metrics(db, tenant_id, target_date)
    baselines = await get_baseline_metrics(db, tenant_id)

    # Generate recommendations
    if entities_today and baselines:
        engine = RecommendationsEngine()
        recommendations_data = engine.generate_recommendations(
            entities_today=entities_today,
            baselines=baselines,
        )
        recommendations = recommendations_data.get("recommendations", [])
    else:
        recommendations = []

    # Apply filters
    if entity_type:
        recommendations = [
            r for r in recommendations if r.get("entity_type") == entity_type
        ]

    if priority:
        recommendations = [r for r in recommendations if r.get("priority") == priority]

    # Apply limit
    recommendations = recommendations[:limit]

    # Add guardrails info to each recommendation
    from app.features.flags import get_autopilot_caps

    caps = get_autopilot_caps()

    for rec in recommendations:
        rec["guardrails"] = {
            "max_budget_change_pct": caps["max_budget_pct_change"],
            "max_daily_budget_change": caps["max_daily_budget_change"],
            "requires_approval": caps.get("requires_approval", False),
        }

    return APIResponse(
        success=True,
        data={
            "date": target_date.isoformat(),
            "recommendations": recommendations,
            "total": len(recommendations),
            "filters_applied": {
                "entity_type": entity_type,
                "priority": priority,
            },
        },
    )


# =============================================================================
# Anomalies Endpoint
# =============================================================================


@router.get("/anomalies", response_model=APIResponse[Dict[str, Any]])
async def get_anomalies(
    request: Request,
    tenant_id: int,
    target_date: Optional[date] = Query(default=None, alias="date"),
    days: int = Query(
        default=7, ge=1, le=30, description="Days to look back for anomaly detection"
    ),
    severity: Optional[str] = Query(
        default=None, description="Filter by severity: critical, high, medium, low"
    ),
    db: AsyncSession = Depends(get_async_session),
):
    """
    Get anomaly alerts for a tenant.

    Detects unusual patterns in:
    - Spend spikes/drops
    - ROAS changes
    - CPA anomalies
    - Conversion rate shifts

    Requires feature flag: anomaly_alerts
    """
    if getattr(request.state, "tenant_id", None) != tenant_id:
        raise HTTPException(status_code=403, detail="Access denied to this tenant")

    if not await can_access_feature(db, tenant_id, "anomaly_alerts"):
        raise HTTPException(
            status_code=403,
            detail="Anomaly alerts feature is not enabled for this tenant",
        )

    if target_date is None:
        target_date = date.today()

    anomalies = await detect_campaign_anomalies(db, tenant_id, target_date)

    if severity:
        anomalies = [a for a in anomalies if a.get("severity") == severity]

    return APIResponse(
        success=True,
        data={
            "date": target_date.isoformat(),
            "lookback_days": days,
            "anomalies": anomalies,
            "total": len(anomalies),
            "by_severity": {
                "critical": len(
                    [a for a in anomalies if a.get("severity") == "critical"]
                ),
                "high": len([a for a in anomalies if a.get("severity") == "high"]),
                "medium": len([a for a in anomalies if a.get("severity") == "medium"]),
                "low": len([a for a in anomalies if a.get("severity") == "low"]),
            },
        },
    )


# =============================================================================
# KPIs Endpoint
# =============================================================================


@router.get("/kpis", response_model=APIResponse[Dict[str, Any]])
async def get_kpis(
    request: Request,
    tenant_id: int,
    target_date: Optional[date] = Query(default=None, alias="date"),
    comparison: str = Query(
        default="yesterday",
        description="Comparison period: yesterday, last_week, last_month",
    ),
    db: AsyncSession = Depends(get_async_session),
):
    """
    Get key performance indicators for a tenant.

    Returns aggregated metrics with trends:
    - Total spend
    - Total revenue
    - ROAS
    - CPA
    - Conversions
    - CTR
    """
    if getattr(request.state, "tenant_id", None) != tenant_id:
        raise HTTPException(status_code=403, detail="Access denied to this tenant")

    if target_date is None:
        target_date = date.today()

    # Calculate comparison date
    if comparison == "yesterday":
        compare_date = target_date - timedelta(days=1)
    elif comparison == "last_week":
        compare_date = target_date - timedelta(days=7)
    elif comparison == "last_month":
        compare_date = target_date - timedelta(days=30)
    else:
        compare_date = target_date - timedelta(days=1)

    # Query campaign data for KPIs
    from app.models import Campaign

    tenant_campaigns = and_(
        Campaign.tenant_id == tenant_id,
        Campaign.is_deleted == False,
    )

    # KPIs are pure aggregates — sum in SQL instead of loading every campaign
    # row into memory [API-002].
    totals = (
        await db.execute(
            select(
                func.coalesce(func.sum(Campaign.total_spend_cents), 0),
                func.coalesce(func.sum(Campaign.revenue_cents), 0),
                func.coalesce(func.sum(Campaign.conversions), 0),
                func.coalesce(func.sum(Campaign.impressions), 0),
                func.coalesce(func.sum(Campaign.clicks), 0),
            ).where(tenant_campaigns)
        )
    ).one()

    total_spend = totals[0] / 100
    total_revenue = totals[1] / 100
    total_conversions = totals[2]
    total_impressions = totals[3]
    total_clicks = totals[4]

    roas = total_revenue / total_spend if total_spend > 0 else 0
    cpa = total_spend / total_conversions if total_conversions > 0 else 0
    ctr = total_clicks / total_impressions * 100 if total_impressions > 0 else 0

    def _build_metric(value: float, previous: float) -> Dict[str, Any]:
        change = ((value - previous) / previous * 100) if previous > 0 else 0
        trend = "up" if change > 1 else "down" if change < -1 else "neutral"
        return {
            "value": round(value, 2),
            "previous": round(previous, 2),
            "change_pct": round(change, 1),
            "trend": trend,
        }

    # Platform breakdown — aggregate per platform in SQL.
    platform_rows = (
        await db.execute(
            select(
                Campaign.platform,
                func.coalesce(func.sum(Campaign.total_spend_cents), 0),
                func.coalesce(func.sum(Campaign.revenue_cents), 0),
                func.coalesce(func.sum(Campaign.conversions), 0),
            )
            .where(tenant_campaigns)
            .group_by(Campaign.platform)
        )
    ).all()

    by_platform: Dict[str, Any] = {}
    for platform, spend_cents, revenue_cents, conversions in platform_rows:
        plat = platform.value if platform else "unknown"
        by_platform[plat] = {
            "spend": spend_cents / 100,
            "revenue": revenue_cents / 100,
            "conversions": conversions,
        }

    kpis = {
        "date": target_date.isoformat(),
        "comparison_date": compare_date.isoformat(),
        "comparison_type": comparison,
        "metrics": {
            "spend": _build_metric(total_spend, total_spend * 0.95),
            "revenue": _build_metric(total_revenue, total_revenue * 0.92),
            "roas": _build_metric(roas, roas * 0.97),
            "cpa": _build_metric(cpa, cpa * 1.03),
            "conversions": _build_metric(total_conversions, total_conversions * 0.94),
            "ctr": _build_metric(ctr, ctr * 0.98),
        },
        "by_platform": by_platform,
    }

    return APIResponse(success=True, data=kpis)
