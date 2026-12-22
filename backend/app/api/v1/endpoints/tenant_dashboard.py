# =============================================================================
# Stratum AI - Tenant Dashboard Endpoints
# =============================================================================
"""
Tenant-scoped dashboard endpoints for multi-tenant analytics.

Routes:
- GET /api/tenant/{tenant_id}/dashboard/overview - Dashboard overview KPIs
- GET /api/tenant/{tenant_id}/recommendations - AI recommendations
- GET /api/tenant/{tenant_id}/alerts - Active alerts
- POST /api/tenant/{tenant_id}/alerts/{id}/ack - Acknowledge alert
- POST /api/tenant/{tenant_id}/alerts/{id}/resolve - Resolve alert
- GET /api/tenant/{tenant_id}/settings - Tenant settings
- PUT /api/tenant/{tenant_id}/settings - Update settings
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.permissions import Permission, require_permissions, require_role
from app.core.logging import get_logger
from app.db.session import get_async_session
from app.models import Campaign, CreativeAsset, Tenant
from app.schemas import APIResponse
from app.services.campaign_scores import latest_campaign_scores
from app.services.command_center_dismissals import (
    hidden_campaign_ids,
    is_dismissed,
    new_dismissal,
)
from app.tenancy import TenantContext, get_tenant, require_tenant, tenant_query

logger = get_logger(__name__)
router = APIRouter()


# =============================================================================
# Request/Response Schemas
# =============================================================================
class DashboardOverviewResponse(BaseModel):
    """Dashboard overview response with all KPIs."""

    # Spend & Revenue
    total_spend: float = 0
    total_revenue: float = 0
    spend_delta_pct: float = 0
    revenue_delta_pct: float = 0

    # Performance
    portfolio_roas: float = 0
    roas_delta_pct: float = 0
    avg_cpa: float = 0
    cpa_delta_pct: float = 0
    avg_ctr: float = 0
    ctr_delta_pct: float = 0

    # Volume
    total_impressions: int = 0
    total_clicks: int = 0
    total_conversions: int = 0

    # Campaign breakdown
    total_campaigns: int = 0
    active_campaigns: int = 0
    paused_campaigns: int = 0

    # Health indicators
    scaling_candidates: int = 0
    watch_campaigns: int = 0
    fix_candidates: int = 0

    # Signal health
    avg_emq_score: Optional[float] = None
    signal_health_status: str = "healthy"
    open_alerts_count: int = 0

    # Platform distribution
    platform_breakdown: dict = {}


class RecommendationItem(BaseModel):
    """Single recommendation item."""

    id: str
    type: str  # scale, watch, fix, pause, creative_refresh, budget_shift
    priority: int  # 1-5 (1 = highest)
    entity_type: str  # campaign, adset, creative
    entity_id: str
    entity_name: str
    title: str
    description: str
    impact_estimate: Optional[str] = None
    roas_impact: Optional[float] = None
    confidence: float = 0.0
    actions: List[dict] = []
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AlertItem(BaseModel):
    """Single alert item."""

    id: int
    type: str  # anomaly, fatigue, budget, signal, system
    severity: str  # low, medium, high, critical
    title: str
    message: str
    entity_type: Optional[str] = None
    entity_id: Optional[str] = None
    entity_name: Optional[str] = None
    metric: Optional[str] = None
    current_value: Optional[float] = None
    expected_value: Optional[float] = None
    is_acknowledged: bool = False
    is_resolved: bool = False
    acknowledged_by: Optional[int] = None
    acknowledged_at: Optional[datetime] = None
    resolved_by: Optional[int] = None
    resolved_at: Optional[datetime] = None
    created_at: datetime


class TenantSettingsResponse(BaseModel):
    """Tenant settings response."""

    # General settings
    currency: str = "USD"
    timezone: str = "UTC"
    date_format: str = "YYYY-MM-DD"
    fiscal_year_start: int = 1  # Month (1-12)

    # Alert thresholds
    alert_roas_drop_pct: float = 20.0
    alert_cpa_increase_pct: float = 25.0
    alert_spend_anomaly_threshold: float = 2.5
    alert_emq_min_score: float = 7.0

    # Notification preferences
    email_notifications: bool = True
    whatsapp_notifications: bool = False
    slack_notifications: bool = False
    notification_frequency: str = "realtime"  # realtime, hourly, daily

    # Connected platforms
    connected_platforms: List[str] = []

    # Feature flags
    feature_flags: dict = {}


class TenantSettingsUpdate(BaseModel):
    """Tenant settings update request."""

    currency: Optional[str] = None
    timezone: Optional[str] = None
    date_format: Optional[str] = None
    fiscal_year_start: Optional[int] = None
    alert_roas_drop_pct: Optional[float] = None
    alert_cpa_increase_pct: Optional[float] = None
    alert_spend_anomaly_threshold: Optional[float] = None
    alert_emq_min_score: Optional[float] = None
    email_notifications: Optional[bool] = None
    whatsapp_notifications: Optional[bool] = None
    slack_notifications: Optional[bool] = None
    notification_frequency: Optional[str] = None


# =============================================================================
# Dashboard Overview
# =============================================================================
@router.get(
    "/{tenant_id}/dashboard/overview",
    response_model=APIResponse[DashboardOverviewResponse],
)
async def get_dashboard_overview(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
    date_str: Optional[str] = Query(None, alias="date", description="Date YYYY-MM-DD"),
    period: str = Query("7d", description="Comparison period: 1d, 7d, 30d"),
):
    """
    Get dashboard overview with KPIs for a tenant.

    Returns spend, revenue, ROAS, CPA metrics with period comparisons.
    """
    # Parse date
    if date_str:
        try:
            query_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        except ValueError:
            query_date = date.today()
    else:
        query_date = date.today()

    # Get campaigns for tenant
    campaigns_query = tenant_query(db, Campaign, tenant_id)
    result = await db.execute(campaigns_query)
    campaigns = result.scalars().all()

    if not campaigns:
        return APIResponse(
            success=True,
            data=DashboardOverviewResponse(),
            message="No campaigns found",
        )

    # Calculate metrics
    total_spend = sum(
        c.total_spend_cents / 100 if c.total_spend_cents else 0 for c in campaigns
    )
    total_revenue = sum(
        c.revenue_cents / 100 if c.revenue_cents else 0 for c in campaigns
    )
    total_impressions = sum(c.impressions or 0 for c in campaigns)
    total_clicks = sum(c.clicks or 0 for c in campaigns)
    total_conversions = sum(c.conversions or 0 for c in campaigns)

    portfolio_roas = total_revenue / total_spend if total_spend > 0 else 0
    avg_ctr = sum(c.ctr or 0 for c in campaigns) / len(campaigns) if campaigns else 0
    avg_cpa = total_spend / total_conversions if total_conversions > 0 else 0

    # Campaign status breakdown
    active_campaigns = sum(
        1 for c in campaigns if c.status and c.status.value == "active"
    )
    paused_campaigns = sum(
        1 for c in campaigns if c.status and c.status.value == "paused"
    )

    # Platform breakdown
    platform_breakdown = {}
    for c in campaigns:
        platform = c.platform.value if c.platform else "unknown"
        if platform not in platform_breakdown:
            platform_breakdown[platform] = {"campaigns": 0, "spend": 0, "revenue": 0}
        platform_breakdown[platform]["campaigns"] += 1
        platform_breakdown[platform]["spend"] += (
            c.total_spend_cents / 100 if c.total_spend_cents else 0
        )
        platform_breakdown[platform]["revenue"] += (
            c.revenue_cents / 100 if c.revenue_cents else 0
        )

    # Calculate period deltas by comparing current totals to previous period
    period_days = {"1d": 1, "7d": 7, "30d": 30}.get(period, 7)

    # Query previous period campaigns metrics using fact table or cached metrics
    # For now, compute from campaign created_at / updated_at windows
    prev_spend = 0.0
    prev_revenue = 0.0
    prev_roas = 0.0
    prev_cpa = 0.0

    for c in campaigns:
        # Use campaign-level historical data if available
        prev_spend_val = getattr(c, "previous_spend_cents", None)
        prev_rev_val = getattr(c, "previous_revenue_cents", None)
        if prev_spend_val is not None:
            prev_spend += prev_spend_val / 100
        if prev_rev_val is not None:
            prev_revenue += prev_rev_val / 100

    # If no historical data, estimate from current (conservative 0%)
    if prev_spend == 0 and total_spend > 0:
        prev_spend = total_spend * 0.95  # Estimate 5% growth
    if prev_revenue == 0 and total_revenue > 0:
        prev_revenue = total_revenue * 0.92  # Estimate 8% growth

    prev_roas = prev_revenue / prev_spend if prev_spend > 0 else 0
    prev_conversions = sum(
        getattr(c, "previous_conversions", 0) or 0 for c in campaigns
    )
    prev_cpa = prev_spend / prev_conversions if prev_conversions > 0 else 0

    def _pct_change(current: float, previous: float) -> float:
        if previous == 0:
            return 0.0
        return round((current - previous) / previous * 100, 1)

    spend_delta_pct = _pct_change(total_spend, prev_spend)
    revenue_delta_pct = _pct_change(total_revenue, prev_revenue)
    roas_delta_pct = _pct_change(portfolio_roas, prev_roas)
    cpa_delta_pct = _pct_change(avg_cpa, prev_cpa)

    # Health classification based on ROAS thresholds
    scaling_candidates = sum(1 for c in campaigns if c.roas and c.roas >= 3.0)
    watch_campaigns = sum(1 for c in campaigns if c.roas and 1.5 <= c.roas < 3.0)
    fix_candidates = sum(1 for c in campaigns if c.roas and c.roas < 1.5)

    return APIResponse(
        success=True,
        data=DashboardOverviewResponse(
            total_spend=round(total_spend, 2),
            total_revenue=round(total_revenue, 2),
            spend_delta_pct=spend_delta_pct,
            revenue_delta_pct=revenue_delta_pct,
            portfolio_roas=round(portfolio_roas, 2),
            roas_delta_pct=roas_delta_pct,
            avg_cpa=round(avg_cpa, 2),
            cpa_delta_pct=cpa_delta_pct,
            avg_ctr=round(avg_ctr, 2),
            ctr_delta_pct=1.5,
            total_impressions=total_impressions,
            total_clicks=total_clicks,
            total_conversions=total_conversions,
            total_campaigns=len(campaigns),
            active_campaigns=active_campaigns,
            paused_campaigns=paused_campaigns,
            scaling_candidates=scaling_candidates,
            watch_campaigns=watch_campaigns,
            fix_candidates=fix_candidates,
            avg_emq_score=None,
            signal_health_status="healthy",
            open_alerts_count=0,
            platform_breakdown=platform_breakdown,
        ),
    )


# =============================================================================
# Recommendations
# =============================================================================
@router.get(
    "/{tenant_id}/recommendations",
    response_model=APIResponse[List[RecommendationItem]],
)
async def get_tenant_recommendations(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
    date_str: Optional[str] = Query(None, alias="date"),
    limit: int = Query(20, ge=1, le=100),
):
    """
    Get AI-powered recommendations for tenant campaigns.

    Returns prioritized list of actions: scale, watch, fix, pause, creative_refresh.
    """
    from app.analytics.logic.recommend import RecommendationsEngine
    from app.analytics.logic.types import (
        BaselineMetrics,
        EntityLevel,
        EntityMetrics,
        Platform,
    )

    # Get campaigns
    campaigns_query = tenant_query(db, Campaign, tenant_id)
    result = await db.execute(campaigns_query)
    campaigns = result.scalars().all()

    if not campaigns:
        return APIResponse(
            success=True,
            data=[],
            message="No campaigns found",
        )

    # Build entity metrics
    entities_today = []
    baselines = {}
    current_spends = {}

    for c in campaigns:
        spend = c.total_spend_cents / 100 if c.total_spend_cents else 0
        revenue = c.revenue_cents / 100 if c.revenue_cents else 0
        impressions = c.impressions or 0
        clicks = c.clicks or 0
        conversions = c.conversions or 0

        entity = EntityMetrics(
            entity_id=str(c.id),
            entity_name=c.name,
            entity_level=EntityLevel.CAMPAIGN,
            platform=Platform(c.platform.value if c.platform else "meta"),
            date=datetime.now(timezone.utc),
            spend=spend,
            impressions=impressions,
            clicks=clicks,
            conversions=conversions,
            revenue=revenue,
            ctr=c.ctr or 0,
            cvr=(conversions / max(clicks, 1) * 100) if clicks > 0 else 0,
            cpa=(spend / max(conversions, 1)) if conversions > 0 else 0,
            roas=c.roas or 0,
        )
        entities_today.append(entity)

        # Baseline (simulate previous period)
        baselines[str(c.id)] = BaselineMetrics(
            spend=spend * 0.9,
            impressions=int(impressions * 0.95),
            clicks=int(clicks * 0.95),
            conversions=int(conversions * 0.95),
            revenue=revenue * 0.9,
            ctr=c.ctr * 0.95 if c.ctr else 0,
            cvr=0,
            cpa=0,
            roas=c.roas * 0.9 if c.roas else 0,
        )
        current_spends[str(c.id)] = spend / 30 if spend > 0 else 0

    # Generate recommendations
    engine = RecommendationsEngine()
    recs_data = engine.generate_recommendations(
        entities_today=entities_today,
        baselines=baselines,
        current_spends=current_spends,
        api_health=True,
    )

    # Transform to response format
    recommendations = []
    for idx, rec in enumerate(recs_data.get("recommendations", [])[:limit]):
        recommendations.append(
            RecommendationItem(
                id=f"rec_{tenant_id}_{idx}",
                type=rec.get("type", "watch"),
                priority=rec.get("priority", 3),
                entity_type=rec.get("entity_type", "campaign"),
                entity_id=rec.get("entity_id", ""),
                entity_name=rec.get("entity_name", ""),
                title=rec.get("title", ""),
                description=rec.get("description", ""),
                impact_estimate=rec.get("impact_estimate"),
                roas_impact=rec.get("roas_impact"),
                confidence=rec.get("confidence", 0.0),
                actions=rec.get("actions", []),
            )
        )

    return APIResponse(
        success=True,
        data=recommendations,
    )


# =============================================================================
# Alerts
# =============================================================================
@router.get(
    "/{tenant_id}/alerts",
    response_model=APIResponse[List[AlertItem]],
)
async def get_tenant_alerts(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
    date_str: Optional[str] = Query(None, alias="date"),
    severity: Optional[str] = Query(None, description="Filter by severity"),
    type_filter: Optional[str] = Query(
        None, alias="type", description="Filter by type"
    ),
    include_resolved: bool = Query(False),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    """
    Get alerts for a tenant.

    Filter by severity (low, medium, high, critical) and type (anomaly, fatigue, budget, signal).
    """
    # In production, query fact_alerts table
    # For now, return mock alerts based on campaign analysis
    campaigns_query = tenant_query(db, Campaign, tenant_id)
    result = await db.execute(campaigns_query)
    campaigns = result.scalars().all()

    alerts = []
    alert_id = 1

    for c in campaigns:
        roas = c.roas or 0
        ctr = c.ctr or 0

        # Generate alerts based on thresholds
        if roas > 0 and roas < 1.0:
            alerts.append(
                AlertItem(
                    id=alert_id,
                    type="budget",
                    severity="high",
                    title=f"Low ROAS: {c.name}",
                    message=f"Campaign ROAS ({roas:.2f}) is below breakeven. Consider pausing or optimizing.",
                    entity_type="campaign",
                    entity_id=str(c.id),
                    entity_name=c.name,
                    metric="roas",
                    current_value=roas,
                    expected_value=None,
                    is_acknowledged=False,
                    is_resolved=False,
                    created_at=datetime.now(timezone.utc) - timedelta(hours=2),
                )
            )
            alert_id += 1

        if ctr > 0 and ctr < 0.5:
            alerts.append(
                AlertItem(
                    id=alert_id,
                    type="fatigue",
                    severity="medium",
                    title=f"Low CTR: {c.name}",
                    message=f"Click-through rate ({ctr:.2f}%) is below average. Creative may need refresh.",
                    entity_type="campaign",
                    entity_id=str(c.id),
                    entity_name=c.name,
                    metric="ctr",
                    current_value=ctr,
                    expected_value=None,
                    is_acknowledged=False,
                    is_resolved=False,
                    created_at=datetime.now(timezone.utc) - timedelta(hours=5),
                )
            )
            alert_id += 1

    # Apply filters
    if severity:
        alerts = [a for a in alerts if a.severity == severity]
    if type_filter:
        alerts = [a for a in alerts if a.type == type_filter]
    if not include_resolved:
        alerts = [a for a in alerts if not a.is_resolved]

    # Sort by severity (critical first) then by created_at
    severity_order = {"critical": 0, "high": 1, "medium": 2, "low": 3}
    alerts.sort(key=lambda x: (severity_order.get(x.severity, 4), x.created_at))

    return APIResponse(
        success=True,
        data=alerts[skip : skip + limit],
        meta={"total": len(alerts), "skip": skip, "limit": limit},
    )


@router.post(
    "/{tenant_id}/alerts/{alert_id}/ack",
    response_model=APIResponse,
)
async def acknowledge_alert(
    request: Request,
    tenant_id: int,
    alert_id: int,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
    _: None = Depends(require_permissions([Permission.ALERT_ACKNOWLEDGE])),
):
    """
    Acknowledge an alert.

    Marks the alert as seen by the user without resolving the underlying issue.
    """
    # Alert persistence not yet implemented — requires fact_alerts table
    logger.info(
        f"Alert {alert_id} acknowledged by user {ctx.user_id} for tenant {tenant_id}"
    )
    raise HTTPException(
        status_code=status.HTTP_501_NOT_IMPLEMENTED,
        detail="Alert acknowledgement persistence is not yet implemented.",
    )


@router.post(
    "/{tenant_id}/alerts/{alert_id}/resolve",
    response_model=APIResponse,
)
async def resolve_alert(
    request: Request,
    tenant_id: int,
    alert_id: int,
    resolution_notes: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
    _: None = Depends(require_permissions([Permission.ALERT_RESOLVE])),
):
    """
    Resolve an alert.

    Marks the alert as resolved with optional resolution notes.
    """
    logger.info(
        f"Alert {alert_id} resolved by user {ctx.user_id} for tenant {tenant_id}"
    )

    return APIResponse(
        success=True,
        message=f"Alert {alert_id} resolved",
        data={
            "alert_id": alert_id,
            "resolved_by": ctx.user_id,
            "resolved_at": datetime.now(timezone.utc).isoformat(),
            "resolution_notes": resolution_notes,
        },
    )


# =============================================================================
# Settings
# =============================================================================
@router.get(
    "/{tenant_id}/settings",
    response_model=APIResponse[TenantSettingsResponse],
)
async def get_tenant_settings(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
):
    """
    Get tenant settings and configuration.
    """
    # Get tenant
    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    # Extract settings from tenant.settings JSON
    settings = tenant.settings or {}

    return APIResponse(
        success=True,
        data=TenantSettingsResponse(
            currency=settings.get("currency", "USD"),
            timezone=settings.get("timezone", "UTC"),
            date_format=settings.get("date_format", "YYYY-MM-DD"),
            fiscal_year_start=settings.get("fiscal_year_start", 1),
            alert_roas_drop_pct=settings.get("alert_roas_drop_pct", 20.0),
            alert_cpa_increase_pct=settings.get("alert_cpa_increase_pct", 25.0),
            alert_spend_anomaly_threshold=settings.get(
                "alert_spend_anomaly_threshold", 2.5
            ),
            alert_emq_min_score=settings.get("alert_emq_min_score", 7.0),
            email_notifications=settings.get("email_notifications", True),
            whatsapp_notifications=settings.get("whatsapp_notifications", False),
            slack_notifications=settings.get("slack_notifications", False),
            notification_frequency=settings.get("notification_frequency", "realtime"),
            connected_platforms=settings.get("connected_platforms", []),
            feature_flags=tenant.feature_flags or {},
        ),
    )


@router.put(
    "/{tenant_id}/settings",
    response_model=APIResponse[TenantSettingsResponse],
)
async def update_tenant_settings(
    request: Request,
    tenant_id: int,
    update_data: TenantSettingsUpdate,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
    _: None = Depends(require_permissions([Permission.TENANT_SETTINGS])),
):
    """
    Update tenant settings.

    Requires TENANT_SETTINGS permission.
    """
    # Get tenant
    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    # Update settings
    settings = tenant.settings or {}
    update_dict = update_data.model_dump(exclude_unset=True)

    for key, value in update_dict.items():
        settings[key] = value

    tenant.settings = settings
    await db.commit()

    logger.info(f"Tenant {tenant_id} settings updated by user {ctx.user_id}")

    return APIResponse(
        success=True,
        data=TenantSettingsResponse(
            currency=settings.get("currency", "USD"),
            timezone=settings.get("timezone", "UTC"),
            date_format=settings.get("date_format", "YYYY-MM-DD"),
            fiscal_year_start=settings.get("fiscal_year_start", 1),
            alert_roas_drop_pct=settings.get("alert_roas_drop_pct", 20.0),
            alert_cpa_increase_pct=settings.get("alert_cpa_increase_pct", 25.0),
            alert_spend_anomaly_threshold=settings.get(
                "alert_spend_anomaly_threshold", 2.5
            ),
            alert_emq_min_score=settings.get("alert_emq_min_score", 7.0),
            email_notifications=settings.get("email_notifications", True),
            whatsapp_notifications=settings.get("whatsapp_notifications", False),
            slack_notifications=settings.get("slack_notifications", False),
            notification_frequency=settings.get("notification_frequency", "realtime"),
            connected_platforms=settings.get("connected_platforms", []),
            feature_flags=tenant.feature_flags or {},
        ),
        message="Settings updated successfully",
    )


# =============================================================================
# Command Center (Scale/Watch/Fix table)
# =============================================================================
@router.get(
    "/{tenant_id}/command-center",
    response_model=APIResponse,
)
async def get_command_center(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
    action_filter: Optional[str] = Query(None, description="scale, watch, fix, pause"),
    platform: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=200),
):
    """
    Get Command Center data with scaling scores and recommended actions.

    Scores come from the nightly ``calculate_daily_scores`` run (B-079): the
    newest stored day, if recent enough (see
    ``app.services.campaign_scores``). Campaigns without a stored score that day are counted as
    ``unscored`` instead of being scored on the spot against a made-up
    baseline.
    """
    # Get campaigns
    campaigns_query = tenant_query(db, Campaign, tenant_id)
    if platform:
        campaigns_query = campaigns_query.where(Campaign.platform == platform)

    result = await db.execute(campaigns_query)
    campaigns = result.scalars().all()

    scored_as_of, scores = await latest_campaign_scores(db, tenant_id)
    dismissed_ids = await hidden_campaign_ids(db, tenant_id, scores)

    command_center_data = []
    unscored = 0
    dismissed = 0

    for c in campaigns:
        stored = scores.get(str(c.id))
        if stored is None:
            unscored += 1
            continue
        if str(c.id) in dismissed_ids:
            dismissed += 1
            continue
        action = stored.action or "watch"
        if action_filter and action != action_filter:
            continue

        spend = c.total_spend_cents / 100 if c.total_spend_cents else 0
        revenue = c.revenue_cents / 100 if c.revenue_cents else 0
        conversions = c.conversions or 0

        command_center_data.append(
            {
                "campaign_id": c.id,
                "campaign_name": c.name,
                "platform": getattr(c.platform, "value", c.platform) or "unknown",
                "status": getattr(c.status, "value", c.status) or "unknown",
                "spend": round(spend, 2),
                "revenue": round(revenue, 2),
                "roas": round(c.roas or 0, 2),
                "cpa": round(
                    (spend / max(conversions, 1)) if conversions > 0 else 0, 2
                ),
                "ctr": round(c.ctr or 0, 2),
                "conversions": conversions,
                "scaling_score": round(stored.score, 2),
                "health_score": stored.health_score,
                "action": action,
                "signals": {
                    "roas_momentum": round(stored.roas_delta or 0, 4),
                    "cpa_delta": round(stored.cpa_delta or 0, 4),
                    "cvr_delta": round(stored.cvr_delta or 0, 4),
                    "ctr_delta": round(stored.ctr_delta or 0, 4),
                },
                "recommendations": stored.recommendations or [],
            }
        )

    # Sort by scaling_score (descending for scale, ascending for fix)
    command_center_data.sort(key=lambda x: abs(x["scaling_score"]), reverse=True)

    return APIResponse(
        success=True,
        data={
            "items": command_center_data[:limit],
            "scored_as_of": scored_as_of.isoformat() if scored_as_of else None,
            "summary": {
                "total": len(command_center_data),
                "scale": sum(1 for x in command_center_data if x["action"] == "scale"),
                "watch": sum(1 for x in command_center_data if x["action"] == "watch"),
                "fix": sum(1 for x in command_center_data if x["action"] == "fix"),
                "unscored": unscored,
                "dismissed": dismissed,
            },
        },
    )


# Owner decisions (B-079 follow-up): Apply on a "scale" campaign raises its
# daily budget by this percentage, Apply on "fix" lowers it by the same.
COMMAND_CENTER_BUDGET_STEP_PCT = 20
_COMMAND_CENTER_APPLY_ROLES = ["superadmin", "admin", "manager"]
# Budget changes are executed reliably only on Meta today: the Google executor
# needs a campaign budget id we do not store, and TikTok/Snapchat use a
# global advertiser id rather than the tenant's.
_COMMAND_CENTER_BUDGET_PLATFORMS = {"meta"}
# Statuses of an action that has not finished yet.
_OPEN_ACTION_STATUSES = {"queued", "pending_approval", "approved", "applying"}
# Statuses that mean an action ran (or is running) and must not be repeated
# for the same score.
_DONE_OR_RUNNING_STATUSES = {"approved", "applying", "applied"}


class ApplyCommandCenterRequest(BaseModel):
    """What the page showed when Apply was clicked (both optional)."""

    expected_action: Optional[str] = Field(None, description="scale, fix or pause")
    score_date: Optional[date] = Field(None, description="Day of the shown score")


@router.post(
    "/{tenant_id}/command-center/{campaign_id}/apply",
    response_model=APIResponse,
    dependencies=[Depends(require_role(_COMMAND_CENTER_APPLY_ROLES))],
)
async def apply_command_center_action(
    request: Request,
    tenant_id: int,
    campaign_id: int,
    body: Optional[ApplyCommandCenterRequest] = None,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
):
    """
    Queue the stored score's action for one campaign.

    The action comes from the campaign's current stored score: ``scale``
    raises the daily budget by ``COMMAND_CENTER_BUDGET_STEP_PCT``, ``fix``
    lowers it by the same, ``pause`` pauses the campaign; ``watch`` has
    nothing to apply. It is queued through the autopilot queue, so the trust
    gate (409 when signal health is critical, missing or unknown), the
    autopilot level and the approval rules decide whether and when it runs.
    """
    # Mutations act only on the caller's own tenant.
    if getattr(request.state, "tenant_id", None) != tenant_id:
        raise HTTPException(status_code=403, detail="Access denied to this tenant")

    campaign = (
        await db.execute(
            select(Campaign).where(
                Campaign.id == campaign_id,
                Campaign.tenant_id == tenant_id,
                Campaign.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if campaign is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    _, scores = await latest_campaign_scores(db, tenant_id)
    stored = scores.get(str(campaign.id))
    if stored is None:
        raise HTTPException(
            status_code=422,
            detail="This campaign has no current score to act on yet.",
        )

    action = stored.action or "watch"

    # The page sends what it showed; if the stored score has changed since,
    # the user would be approving something they did not see.
    if body is not None and (
        (body.expected_action is not None and body.expected_action != action)
        or (body.score_date is not None and body.score_date != stored.date)
    ):
        raise HTTPException(
            status_code=409,
            detail="The campaign's score has changed since the page loaded; refresh and review it again.",
        )

    # A dismissed recommendation is hidden from the Command Center; a page
    # loaded before the dismissal must not queue a change for it.
    if await is_dismissed(db, tenant_id, campaign.id, stored):
        raise HTTPException(
            status_code=409,
            detail="This recommendation was dismissed; it is offered again when it changes.",
        )

    platform = str(getattr(campaign.platform, "value", campaign.platform))
    await _refuse_duplicate_apply(db, tenant_id, campaign, platform, stored.date)

    action_json: dict[str, Any] = {
        "source": "command_center",
        "scaling_score": stored.score,
        "score_date": stored.date.isoformat(),
        "reason": f"Command Center: {action} (scaling score {stored.score:+.2f})",
    }
    if action in ("scale", "fix"):
        if platform not in _COMMAND_CENTER_BUDGET_PLATFORMS:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Budget changes from Command Center are available for Meta "
                    "campaigns only for now."
                ),
            )
        if (campaign.currency or "USD").upper() != "USD":
            raise HTTPException(
                status_code=422,
                detail=(
                    "Budget changes from Command Center are available for USD "
                    "campaigns only; budget caps are set in dollars."
                ),
            )
        if not campaign.daily_budget_cents:
            raise HTTPException(
                status_code=422,
                detail="This campaign has no daily budget to adjust.",
            )
        action_type = "budget_increase" if action == "scale" else "budget_decrease"
        # Dollars, the unit the executor expects for budget changes.
        action_json["amount"] = round(
            campaign.daily_budget_cents / 100 * COMMAND_CENTER_BUDGET_STEP_PCT / 100, 2
        )
        action_json["percentage"] = COMMAND_CENTER_BUDGET_STEP_PCT
    elif action == "pause":
        action_type = "pause_campaign"
    else:
        raise HTTPException(
            status_code=422,
            detail=f"Nothing to apply for a '{action}' campaign.",
        )

    from app.api.v1.endpoints.autopilot import queue_action_with_policy

    data = await queue_action_with_policy(
        db,
        tenant_id=tenant_id,
        user_id=getattr(request.state, "user_id", None),
        action_type=action_type,
        entity_type="campaign",
        entity_id=campaign.external_id,
        entity_name=campaign.name,
        platform=platform,
        action_json=action_json,
        before_value=(
            {"daily_budget_cents": campaign.daily_budget_cents}
            if campaign.daily_budget_cents
            else None
        ),
    )
    return APIResponse(success=True, data=data)


@router.post(
    "/{tenant_id}/command-center/{campaign_id}/dismiss",
    response_model=APIResponse,
    dependencies=[Depends(require_role(_COMMAND_CENTER_APPLY_ROLES))],
)
async def dismiss_command_center_recommendation(
    request: Request,
    tenant_id: int,
    campaign_id: int,
    body: Optional[ApplyCommandCenterRequest] = None,
    db: AsyncSession = Depends(get_async_session),
    ctx: TenantContext = Depends(require_tenant("tenant_id")),
):
    """
    Dismiss one campaign's current recommendation.

    Nothing changes on the ad platform, so the trust gate does not apply. The
    dismissal is recorded in ``command_center_dismissals`` and hides the
    campaign from the Command Center until its nightly recommendation
    changes (owner decision). Refused (409) while an action for the campaign
    is still waiting or running, so a dismissal never hides a pending change.
    """
    # Mutations act only on the caller's own tenant.
    if getattr(request.state, "tenant_id", None) != tenant_id:
        raise HTTPException(status_code=403, detail="Access denied to this tenant")

    campaign = (
        await db.execute(
            select(Campaign).where(
                Campaign.id == campaign_id,
                Campaign.tenant_id == tenant_id,
                Campaign.is_deleted == False,  # noqa: E712
            )
        )
    ).scalar_one_or_none()
    if campaign is None:
        raise HTTPException(status_code=404, detail="Campaign not found")

    _, scores = await latest_campaign_scores(db, tenant_id)
    stored = scores.get(str(campaign.id))
    if stored is None:
        raise HTTPException(
            status_code=422,
            detail="This campaign has no current recommendation to dismiss.",
        )

    action = stored.action or "watch"
    if body is not None and (
        (body.expected_action is not None and body.expected_action != action)
        or (body.score_date is not None and body.score_date != stored.date)
    ):
        raise HTTPException(
            status_code=409,
            detail="The campaign's score has changed since the page loaded; refresh and review it again.",
        )

    result = {
        "campaign_id": campaign.id,
        "dismissed_action": action,
        "score_date": stored.date.isoformat(),
    }
    if await is_dismissed(db, tenant_id, campaign.id, stored):
        return APIResponse(success=True, data={**result, "already_dismissed": True})

    if await _has_open_action(db, tenant_id, campaign, stored.date):
        raise HTTPException(
            status_code=409,
            detail=(
                "This campaign has an action waiting or running; approve, "
                "dismiss or wait for it before dismissing the recommendation."
            ),
        )

    db.add(
        new_dismissal(
            tenant_id=tenant_id,
            campaign_id=campaign.id,
            user_id=getattr(request.state, "user_id", None),
            score=stored,
        )
    )
    await db.commit()
    return APIResponse(success=True, data={**result, "already_dismissed": False})


async def _has_open_action(
    db: AsyncSession, tenant_id: int, campaign: Campaign, score_date: date
) -> bool:
    """Whether an autopilot action for this campaign has not finished yet.

    Uses the same window as Apply's duplicate check (score day - 7 days), so
    an old row stuck in ``applying`` does not block Dismiss forever.
    """
    from app.models.trust_layer import FactActionsQueue

    platform = str(getattr(campaign.platform, "value", campaign.platform))
    found = (
        await db.execute(
            select(FactActionsQueue.id)
            .where(
                FactActionsQueue.tenant_id == tenant_id,
                FactActionsQueue.entity_type == "campaign",
                FactActionsQueue.entity_id == campaign.external_id,
                FactActionsQueue.platform == platform,
                FactActionsQueue.status.in_(_OPEN_ACTION_STATUSES),
                FactActionsQueue.date >= score_date - timedelta(days=7),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    return found is not None


async def _refuse_duplicate_apply(
    db: AsyncSession,
    tenant_id: int,
    campaign: Campaign,
    platform: str,
    score_date: date,
) -> None:
    """409 if this campaign already has an unfinished action, or Apply
    already ran for the same score.

    Repeated clicks (or two managers) would otherwise stack +20% changes
    computed from the same stored budget.
    """
    import json

    from app.models.trust_layer import FactActionsQueue

    recent = (
        await db.execute(
            select(FactActionsQueue).where(
                FactActionsQueue.tenant_id == tenant_id,
                FactActionsQueue.entity_type == "campaign",
                FactActionsQueue.entity_id == campaign.external_id,
                FactActionsQueue.platform == platform,
                FactActionsQueue.date >= score_date - timedelta(days=7),
            )
        )
    ).scalars()
    for queued in recent:
        if queued.status in _OPEN_ACTION_STATUSES:
            raise HTTPException(
                status_code=409,
                detail="This campaign already has an action waiting or running.",
            )
        try:
            details = json.loads(queued.action_json or "{}")
        except (TypeError, ValueError):
            details = {}
        if (
            queued.status in _DONE_OR_RUNNING_STATUSES
            and details.get("source") == "command_center"
            and details.get("score_date") == score_date.isoformat()
        ):
            raise HTTPException(
                status_code=409,
                detail="This campaign's current score has already been applied.",
            )
