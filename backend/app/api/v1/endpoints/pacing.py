# =============================================================================
# Stratum AI - Pacing & Forecasting API Endpoints
# =============================================================================
"""
API endpoints for targets, pacing, and forecasting.

Endpoints:
- Targets: CRUD operations for spend/revenue/ROAS targets
- Pacing: Real-time pacing calculations and projections
- Forecasts: EWMA-based metric forecasting
- Alerts: Pacing alert management
"""

from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.permissions import require_role, require_super_admin
from app.core.logging import get_logger
from app.models import User
from app.models.pacing import (
    AlertSeverity,
    AlertStatus,
    AlertType,
    TargetMetric,
    TargetPeriod,
)
from app.schemas import APIResponse
from app.services.pacing import (
    ForecastingService,
    PacingAlertService,
    PacingService,
    TargetService,
)
from app.services.pacing.daily_kpis import (
    MAX_DAILY_KPI_RANGE_DAYS,
    list_daily_kpis,
)
from app.services.pacing.forecast_pipeline import (
    FORECAST_HORIZON_DAYS,
)
from app.services.pacing.forecast_pipeline import (
    generate_forecast as generate_pipeline_forecast,
)
from app.services.pacing.forecast_pipeline import (
    latest_stored_forecast,
    rollup_daily_kpis,
)
from app.tenancy.deps import get_current_user, get_db

logger = get_logger(__name__)
router = APIRouter()


async def pacing_tenant_id(request: Request, db: AsyncSession = Depends(get_db)) -> int:
    """The tenant this request acts on, the one its role was checked against.

    That is the token's tenant claim (``/auth/switch-tenant`` changes it,
    together with the role), or, for a superadmin, the X-Tenant-ID tenant once
    the superadmin role is confirmed in the database (only tokens without a
    tenant claim use X-Tenant-ID). Never the user's home
    tenant, which can differ after a switch.
    """
    tenant_id = getattr(request.state, "tenant_id", None)
    if tenant_id is None:
        raise HTTPException(
            status_code=400, detail="Choose a workspace (X-Tenant-ID) to use pacing."
        )
    claims = getattr(request.state, "_jwt_payload", None) or {}
    if claims.get("tenant_id") != tenant_id:
        # Only a superadmin's X-Tenant-ID reaches here (TenantMiddleware); a
        # role claim is not enough, so confirm the role in the database. A
        # verified superadmin may read every tenant under RLS, so isolation
        # on this path rests on pacing filtering by this tenant_id.
        await require_super_admin(request, db)
    return int(tenant_id)


# =============================================================================
# Pydantic Schemas
# =============================================================================


class TargetCreate(BaseModel):
    """Schema for creating a new target."""

    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    metric_type: TargetMetric
    target_value: float = Field(..., gt=0)
    period_type: TargetPeriod = TargetPeriod.MONTHLY
    period_start: date
    period_end: date
    platform: Optional[str] = None
    account_id: Optional[str] = Field(
        None, description="Ad account ID for account-level targets"
    )
    campaign_id: Optional[str] = None
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    warning_threshold_pct: float = Field(default=10.0, ge=0, le=100)
    critical_threshold_pct: float = Field(default=20.0, ge=0, le=100)
    notify_slack: bool = True
    notify_email: bool = True
    notify_whatsapp: bool = False
    notification_recipients: Optional[List[int]] = Field(
        None,
        max_length=50,
        description="User IDs of active users in this tenant who receive alerts",
    )


class TargetUpdate(BaseModel):
    """Schema for updating a target."""

    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    target_value: Optional[float] = Field(None, gt=0)
    min_value: Optional[float] = None
    max_value: Optional[float] = None
    warning_threshold_pct: Optional[float] = Field(None, ge=0, le=100)
    critical_threshold_pct: Optional[float] = Field(None, ge=0, le=100)
    is_active: Optional[bool] = None
    notify_slack: Optional[bool] = None
    notify_email: Optional[bool] = None
    notify_whatsapp: Optional[bool] = None
    notification_recipients: Optional[List[int]] = Field(
        None,
        max_length=50,
        description="User IDs of active users in this tenant who receive alerts",
    )


class TargetResponse(BaseModel):
    """Response schema for a target."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    description: Optional[str]
    metric_type: str
    target_value: float
    period_type: str
    period_start: date
    period_end: date
    platform: Optional[str]
    account_id: Optional[str]
    campaign_id: Optional[str]
    min_value: Optional[float]
    max_value: Optional[float]
    warning_threshold_pct: float
    critical_threshold_pct: float
    is_active: bool
    created_at: datetime


class ForecastRequest(BaseModel):
    """Request schema for forecasting."""

    metric_type: TargetMetric
    forecast_days: int = Field(default=30, ge=1, le=90)
    platform: Optional[str] = None
    account_id: Optional[str] = Field(
        None, description="Ad account ID for account-level forecasting"
    )
    campaign_id: Optional[str] = None
    as_of_date: Optional[date] = None


class AlertAcknowledge(BaseModel):
    """Schema for acknowledging an alert."""

    pass


class AlertResolve(BaseModel):
    """Schema for resolving an alert."""

    resolution_notes: Optional[str] = None


class AlertDismiss(BaseModel):
    """Schema for dismissing an alert."""

    reason: Optional[str] = None


# =============================================================================
# Target Endpoints
# =============================================================================


# Target changes drive alerts to colleagues; same roles as forecast generation.
_TARGET_WRITE_ROLES = ["superadmin", "admin", "manager"]
# Owner decision: acknowledging, resolving and dismissing alerts changes only
# the alert's status; analysts may do it, viewers are read-only.
_ALERT_ACTION_ROLES = ["superadmin", "admin", "manager", "analyst"]


@router.post(
    "/targets",
    response_model=Dict[str, Any],
    dependencies=[Depends(require_role(_TARGET_WRITE_ROLES))],
)
async def create_target(
    target_data: TargetCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Create a new target.

    Targets define goals for metrics like spend, revenue, or ROAS
    over a specific period (monthly, quarterly, etc.).
    """
    service = TargetService(db, tenant_id)
    recipients = await _checked_recipients(service, target_data.notification_recipients)

    target = await service.create_target(
        name=target_data.name,
        description=target_data.description,
        metric_type=target_data.metric_type,
        target_value=target_data.target_value,
        period_type=target_data.period_type,
        period_start=target_data.period_start,
        period_end=target_data.period_end,
        platform=target_data.platform,
        account_id=target_data.account_id,
        campaign_id=target_data.campaign_id,
        min_value=target_data.min_value,
        max_value=target_data.max_value,
        warning_threshold_pct=target_data.warning_threshold_pct,
        critical_threshold_pct=target_data.critical_threshold_pct,
        notify_slack=target_data.notify_slack,
        notify_email=target_data.notify_email,
        notify_whatsapp=target_data.notify_whatsapp,
        notification_recipients=recipients,
        created_by_user_id=current_user.id,
    )

    return {
        "status": "success",
        "message": "Target created successfully",
        "target": {
            "id": str(target.id),
            "name": target.name,
            "metric_type": target.metric_type.value,
            "target_value": target.target_value,
            "period_start": target.period_start.isoformat(),
            "period_end": target.period_end.isoformat(),
        },
    }


@router.get("/targets", response_model=Dict[str, Any])
async def list_targets(
    active_only: bool = Query(True, description="Only show active targets"),
    metric_type: Optional[TargetMetric] = Query(
        None, description="Filter by metric type"
    ),
    platform: Optional[str] = Query(None, description="Filter by platform"),
    account_id: Optional[str] = Query(None, description="Filter by ad account ID"),
    period_type: Optional[TargetPeriod] = Query(
        None, description="Filter by period type"
    ),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """List all targets with optional filters."""
    service = TargetService(db, tenant_id)

    targets = await service.list_targets(
        active_only=active_only,
        metric_type=metric_type,
        platform=platform,
        account_id=account_id,
        period_type=period_type,
    )

    return {
        "status": "success",
        "count": len(targets),
        "targets": [
            {
                "id": str(t.id),
                "name": t.name,
                "metric_type": t.metric_type.value,
                "target_value": t.target_value,
                "period_type": t.period_type.value,
                "period_start": t.period_start.isoformat(),
                "period_end": t.period_end.isoformat(),
                "platform": t.platform,
                "account_id": t.account_id,
                "campaign_id": t.campaign_id,
                "is_active": t.is_active,
            }
            for t in targets
        ],
    }


@router.get("/targets/{target_id}", response_model=Dict[str, Any])
async def get_target(
    target_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Get a specific target by ID."""
    service = TargetService(db, tenant_id)
    target = await service.get_target(target_id)

    if not target:
        raise HTTPException(status_code=404, detail="Target not found")

    return {
        "status": "success",
        "target": {
            "id": str(target.id),
            "name": target.name,
            "description": target.description,
            "metric_type": target.metric_type.value,
            "target_value": target.target_value,
            "target_value_cents": target.target_value_cents,
            "period_type": target.period_type.value,
            "period_start": target.period_start.isoformat(),
            "period_end": target.period_end.isoformat(),
            "platform": target.platform,
            "account_id": target.account_id,
            "campaign_id": target.campaign_id,
            "min_value": target.min_value,
            "max_value": target.max_value,
            "warning_threshold_pct": target.warning_threshold_pct,
            "critical_threshold_pct": target.critical_threshold_pct,
            "is_active": target.is_active,
            "notify_slack": target.notify_slack,
            "notify_email": target.notify_email,
            "notify_whatsapp": target.notify_whatsapp,
            # User IDs only: older targets may still hold free-form
            # addresses, which are not shown to callers.
            "notification_recipients": [
                r for r in (target.notification_recipients or []) if isinstance(r, int)
            ],
            "created_at": target.created_at.isoformat(),
            "updated_at": target.updated_at.isoformat(),
        },
    }


@router.patch(
    "/targets/{target_id}",
    response_model=Dict[str, Any],
    dependencies=[Depends(require_role(_TARGET_WRITE_ROLES))],
)
async def update_target(
    target_id: UUID,
    target_data: TargetUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Update a target."""
    service = TargetService(db, tenant_id)
    changes = target_data.model_dump(exclude_unset=True)
    if "notification_recipients" in changes:
        changes["notification_recipients"] = await _checked_recipients(
            service, target_data.notification_recipients
        )

    target = await service.update_target(target_id, **changes)

    if not target:
        raise HTTPException(status_code=404, detail="Target not found")

    return {
        "status": "success",
        "message": "Target updated successfully",
        "target": {
            "id": str(target.id),
            "name": target.name,
            "target_value": target.target_value,
            "is_active": target.is_active,
        },
    }


@router.delete(
    "/targets/{target_id}",
    response_model=Dict[str, Any],
    dependencies=[Depends(require_role(_TARGET_WRITE_ROLES))],
)
async def delete_target(
    target_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Delete (deactivate) a target."""
    service = TargetService(db, tenant_id)
    success = await service.delete_target(target_id)

    if not success:
        raise HTTPException(status_code=404, detail="Target not found")

    return {
        "status": "success",
        "message": "Target deleted successfully",
    }


async def _checked_recipients(
    service: TargetService, user_ids: Optional[List[int]]
) -> Optional[List[int]]:
    """Recipients as tenant user IDs; 422 for any user not active in this tenant."""
    if user_ids is None:
        return None
    try:
        return await service.validate_recipient_ids(user_ids)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# =============================================================================
# Pacing Endpoints
# =============================================================================


# /targets/{id}/pacing is the frontend-compatibility alias for /target/{id}.
@router.get("/target/{target_id}", response_model=Dict[str, Any])
@router.get("/targets/{target_id}/pacing", response_model=Dict[str, Any])
async def get_target_pacing(
    target_id: UUID,
    as_of_date: Optional[date] = Query(
        None, description="Date to calculate pacing for"
    ),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Get pacing metrics for a specific target.

    Returns MTD actual vs expected, pacing percentage, EOM projections,
    and status flags (on_track, at_risk, will_miss).
    """
    service = PacingService(db, tenant_id)
    pacing = await service.get_target_pacing(target_id, as_of_date)

    if pacing.get("status") == "error":
        raise HTTPException(status_code=404, detail=pacing.get("message"))

    return pacing


# /status and /summary are frontend-compatibility aliases for /all (pacing.ts
# calls those names). Stacked route decorators register all three to one handler.
@router.get("/all", response_model=Dict[str, Any])
@router.get("/status", response_model=Dict[str, Any])
@router.get("/summary", response_model=Dict[str, Any])
async def get_all_pacing(
    as_of_date: Optional[date] = Query(
        None, description="Date to calculate pacing for"
    ),
    metric_type: Optional[TargetMetric] = Query(
        None, description="Filter by metric type"
    ),
    platform: Optional[str] = Query(None, description="Filter by platform"),
    account_id: Optional[str] = Query(None, description="Filter by ad account ID"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Get pacing for all active targets.

    Returns a summary of targets on track, at risk, and will miss,
    along with individual pacing details for each target.
    """
    service = PacingService(db, tenant_id)
    return await service.get_all_targets_pacing(
        as_of_date=as_of_date,
        metric_type=metric_type,
        platform=platform,
        account_id=account_id,
    )


@router.get("/history/{target_id}", response_model=Dict[str, Any])
async def get_pacing_history(
    target_id: UUID,
    start_date: Optional[date] = Query(None, description="Start of date range"),
    end_date: Optional[date] = Query(None, description="End of date range"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Get historical pacing snapshots for a target.

    Returns daily pacing snapshots for trend analysis.
    """
    # Unknown and foreign targets are indistinguishable to the caller.
    if await TargetService(db, tenant_id).get_target(target_id) is None:
        raise HTTPException(status_code=404, detail="Target not found")

    service = PacingService(db, tenant_id)
    history = await service.get_pacing_history(target_id, start_date, end_date)

    return {
        "status": "success",
        "target_id": str(target_id),
        "count": len(history),
        "history": history,
    }


@router.post(
    "/snapshot",
    response_model=Dict[str, Any],
    # Creates alerts (and notifies recipients) or writes snapshots.
    dependencies=[Depends(require_role(_TARGET_WRITE_ROLES))],
)
async def create_pacing_snapshots(
    as_of_date: Optional[date] = Query(None, description="Date for snapshots"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Create pacing snapshots for all active targets.

    Used for historical trend tracking. Should be run daily via cron.
    """
    service = PacingService(db, tenant_id)
    return await service.create_all_snapshots(as_of_date)


# =============================================================================
# Forecast Endpoints
# =============================================================================


@router.post("/forecast", response_model=Dict[str, Any])
async def create_forecast(
    request: ForecastRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Generate a forecast for a metric.

    Uses EWMA (Exponentially Weighted Moving Average) with day-of-week
    seasonality adjustment. Returns daily point forecasts with confidence
    intervals.
    """
    service = ForecastingService(db, tenant_id)

    forecast = await service.forecast_metric(
        metric=request.metric_type,
        forecast_days=request.forecast_days,
        platform=request.platform,
        campaign_id=request.campaign_id,
        as_of_date=request.as_of_date,
    )

    return forecast


@router.get("/forecast/eom", response_model=Dict[str, Any])
async def get_eom_forecast(
    metric_type: TargetMetric = Query(..., description="Metric to forecast"),
    platform: Optional[str] = Query(None, description="Platform filter"),
    campaign_id: Optional[str] = Query(None, description="Campaign filter"),
    month: Optional[date] = Query(
        None, description="Month to forecast (default: current)"
    ),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Get end-of-month forecast for a metric.

    Returns MTD actual, remaining forecast, and projected EOM value
    with confidence intervals.
    """
    service = ForecastingService(db, tenant_id)

    return await service.forecast_eom(
        metric=metric_type,
        platform=platform,
        campaign_id=campaign_id,
        month=month,
    )


# -----------------------------------------------------------------------------
# Stored forecasts (B-079): the routes frontend/src/api/pacing.ts calls.
# Responses use that client's ApiResponse envelope and camelCase Forecast
# shape. Forecasts are stored per tenant and platform only.
# -----------------------------------------------------------------------------


_FORECAST_WRITE_ROLES = ["superadmin", "admin", "manager"]


class GenerateForecastRequest(BaseModel):
    """Body for POST /targets/{id}/forecast/generate."""

    horizon: Optional[int] = Field(None, ge=1, le=90)


def _forecastable_scope(target: Any) -> Optional[str]:
    """The platform a target's forecast is stored under; 422 if none."""
    if target.campaign_id or target.account_id or target.adset_id:
        raise HTTPException(
            status_code=422,
            detail=(
                "Forecasts are available for tenant- or platform-level targets "
                "only, not campaign, ad set or account targets."
            ),
        )
    platform: Optional[str] = target.platform
    return platform


@router.get("/forecast", response_model=APIResponse[Dict[str, Any]])
async def get_metric_forecast(
    metric_type: TargetMetric = Query(..., alias="metricType"),
    platform: Optional[str] = Query(None),
    horizon: int = Query(FORECAST_HORIZON_DAYS, ge=1, le=90),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> APIResponse[Dict[str, Any]]:
    """Newest stored forecast for a metric (all platforms, or one)."""
    forecast = await latest_stored_forecast(
        db, tenant_id, metric_type, platform, horizon
    )
    if forecast is None:
        raise HTTPException(status_code=404, detail="No stored forecast yet")
    return APIResponse(success=True, data=forecast)


@router.get("/targets/{target_id}/forecast", response_model=APIResponse[Dict[str, Any]])
async def get_target_forecast(
    target_id: UUID,
    horizon: int = Query(FORECAST_HORIZON_DAYS, ge=1, le=90),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> APIResponse[Dict[str, Any]]:
    """Newest stored forecast for a target's metric and platform."""
    target = await TargetService(db, tenant_id).get_target(target_id)
    if not target:
        raise HTTPException(status_code=404, detail="Target not found")
    platform = _forecastable_scope(target)

    forecast = await latest_stored_forecast(
        db,
        tenant_id,
        target.metric_type,
        platform,
        horizon,
        target_id=str(target.id),
    )
    if forecast is None:
        raise HTTPException(status_code=404, detail="No stored forecast yet")
    return APIResponse(success=True, data=forecast)


@router.post(
    "/targets/{target_id}/forecast/generate",
    response_model=APIResponse[Dict[str, Any]],
    # Rebuilds the tenant's KPI history and replaces its stored forecast.
    dependencies=[Depends(require_role(_FORECAST_WRITE_ROLES))],
)
async def generate_target_forecast(
    target_id: UUID,
    body: GenerateForecastRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> APIResponse[Dict[str, Any]]:
    """Roll up the tenant's KPIs, then forecast and store the target's metric."""
    target = await TargetService(db, tenant_id).get_target(target_id)
    if not target:
        raise HTTPException(status_code=404, detail="Target not found")
    platform = _forecastable_scope(target)
    horizon = body.horizon or FORECAST_HORIZON_DAYS

    as_of = datetime.now(timezone.utc).date() - timedelta(days=1)
    await rollup_daily_kpis(db, tenant_id, through=as_of)
    result = await generate_pipeline_forecast(
        db, tenant_id, target.metric_type, platform, as_of, horizon=horizon
    )
    if result is None:
        await db.rollback()
        raise HTTPException(
            status_code=422,
            detail="Insufficient history to forecast this metric (need 7 days).",
        )
    await db.commit()

    forecast = await latest_stored_forecast(
        db, tenant_id, target.metric_type, platform, horizon, target_id=str(target.id)
    )
    return APIResponse(success=True, data=forecast)


# =============================================================================
# Daily KPI Endpoints
# =============================================================================


@router.get("/kpis/daily", response_model=APIResponse[List[Dict[str, Any]]])
async def get_daily_kpis(
    start_date: date = Query(..., alias="startDate"),
    end_date: date = Query(..., alias="endDate"),
    platform: Optional[str] = Query(None, description="Platform; omit for all"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> APIResponse[List[Dict[str, Any]]]:
    """The tenant's rolled-up daily KPIs (all platforms, or one platform)."""
    if end_date < start_date:
        raise HTTPException(status_code=422, detail="endDate is before startDate")
    if (end_date - start_date).days + 1 > MAX_DAILY_KPI_RANGE_DAYS:
        raise HTTPException(
            status_code=422,
            detail=f"Date range is limited to {MAX_DAILY_KPI_RANGE_DAYS} days",
        )
    rows = await list_daily_kpis(db, tenant_id, start_date, end_date, platform)
    return APIResponse(success=True, data=rows)


# =============================================================================
# Alert Endpoints
# =============================================================================


@router.get("/alerts", response_model=Dict[str, Any])
async def get_alerts(
    status: Optional[AlertStatus] = Query(None, description="Filter by status"),
    severity: Optional[AlertSeverity] = Query(None, description="Filter by severity"),
    alert_type: Optional[AlertType] = Query(None, description="Filter by type"),
    target_id: Optional[UUID] = Query(None, description="Filter by target"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Get alerts with optional filters."""
    service = PacingAlertService(db, tenant_id)

    # Filter alerts by status (default: ACTIVE)
    if status is None or status == AlertStatus.ACTIVE:
        alerts = await service.get_active_alerts(
            target_id=target_id,
            severity=severity,
            alert_type=alert_type,
        )
    else:
        alerts = await service.get_alerts_by_status(
            status=status,
            target_id=target_id,
            severity=severity,
            alert_type=alert_type,
        )

    return {
        "status": "success",
        "count": len(alerts),
        "alerts": [
            {
                "id": str(a.id),
                "target_id": str(a.target_id) if a.target_id else None,
                "alert_type": a.alert_type.value,
                "severity": a.severity.value,
                "status": a.status.value,
                "title": a.title,
                "message": a.message,
                "pacing_date": a.pacing_date.isoformat(),
                "current_value": a.current_value,
                "target_value": a.target_value,
                "projected_value": a.projected_value,
                "deviation_pct": a.deviation_pct,
                "days_remaining": a.days_remaining,
                "platform": a.platform,
                "account_id": getattr(a, "account_id", None),
                "campaign_id": a.campaign_id,
                "created_at": a.created_at.isoformat(),
            }
            for a in alerts
        ],
    }


# /alerts/stats is the frontend-compatibility alias for /alerts/summary.
@router.get("/alerts/summary", response_model=Dict[str, Any])
@router.get("/alerts/stats", response_model=Dict[str, Any])
async def get_alert_summary(
    start_date: Optional[date] = Query(None, description="Start of period"),
    end_date: Optional[date] = Query(None, description="End of period"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Get alert summary statistics for a time period."""
    service = PacingAlertService(db, tenant_id)
    return await service.get_alert_summary(start_date, end_date)


@router.post(
    "/alerts/check",
    response_model=Dict[str, Any],
    # Creates alerts (and notifies recipients) or writes snapshots.
    dependencies=[Depends(require_role(_TARGET_WRITE_ROLES))],
)
async def check_all_alerts(
    as_of_date: Optional[date] = Query(None, description="Date to check"),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Check all targets for alert conditions.

    Creates new alerts for any targets that are underpacing, overpacing,
    or at risk of missing their targets.
    """
    service = PacingAlertService(db, tenant_id)
    return await service.check_all_targets(as_of_date)


@router.post(
    "/alerts/{alert_id}/acknowledge",
    response_model=Dict[str, Any],
    dependencies=[Depends(require_role(_ALERT_ACTION_ROLES))],
)
async def acknowledge_alert(
    alert_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Acknowledge an alert."""
    service = PacingAlertService(db, tenant_id)
    alert = await service.acknowledge_alert(alert_id, current_user.id)

    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")

    return {
        "status": "success",
        "message": "Alert acknowledged",
        "alert_id": str(alert.id),
    }


@router.post(
    "/alerts/{alert_id}/resolve",
    response_model=Dict[str, Any],
    dependencies=[Depends(require_role(_ALERT_ACTION_ROLES))],
)
async def resolve_alert(
    alert_id: UUID,
    request: AlertResolve,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Resolve an alert."""
    service = PacingAlertService(db, tenant_id)
    alert = await service.resolve_alert(
        alert_id,
        current_user.id,
        request.resolution_notes,
    )

    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")

    return {
        "status": "success",
        "message": "Alert resolved",
        "alert_id": str(alert.id),
    }


@router.post(
    "/alerts/{alert_id}/dismiss",
    response_model=Dict[str, Any],
    dependencies=[Depends(require_role(_ALERT_ACTION_ROLES))],
)
async def dismiss_alert(
    alert_id: UUID,
    request: AlertDismiss,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """Dismiss an alert (false positive or not actionable)."""
    service = PacingAlertService(db, tenant_id)
    alert = await service.dismiss_alert(
        alert_id,
        current_user.id,
        request.reason,
    )

    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")

    return {
        "status": "success",
        "message": "Alert dismissed",
        "alert_id": str(alert.id),
    }


@router.post(
    "/alerts/check-cliff/{target_id}",
    response_model=Dict[str, Any],
    # Creates alerts (and notifies recipients) or writes snapshots.
    dependencies=[Depends(require_role(_TARGET_WRITE_ROLES))],
)
async def check_pacing_cliff(
    target_id: UUID,
    lookback_days: int = Query(7, ge=3, le=30, description="Days to look back"),
    drop_threshold_pct: float = Query(
        30.0, ge=10, le=90, description="Drop threshold %"
    ),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant_id: int = Depends(pacing_tenant_id),
) -> Dict[str, Any]:
    """
    Check for sudden performance drops (pacing cliff).

    Compares recent day to lookback average and creates alert if
    drop exceeds threshold.
    """
    service = PacingAlertService(db, tenant_id)
    alert = await service.check_pacing_cliff(
        target_id,
        lookback_days=lookback_days,
        drop_threshold_pct=drop_threshold_pct,
    )

    if alert:
        return {
            "status": "cliff_detected",
            "alert_id": str(alert.id),
            "message": alert.message,
        }

    return {
        "status": "no_cliff",
        "message": "No significant performance drop detected",
    }
