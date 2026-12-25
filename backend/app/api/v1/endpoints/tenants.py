# =============================================================================
# Stratum AI - Tenant Management Endpoints
# =============================================================================
"""
Tenant (Organization) management endpoints.
Provides CRUD operations for multi-tenant administration.
"""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict
from redis.exceptions import RedisError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.core.security import revoke_tenant_tokens
from app.db.session import get_async_session
from app.models import Tenant, User, UserRole
from app.schemas import (
    APIResponse,
    PaginatedResponse,
    TenantCreate,
    TenantResponse,
    TenantUpdate,
)

logger = get_logger(__name__)
router = APIRouter()


def require_admin(request: Request) -> int:
    """Verify user has admin role."""
    user_role = getattr(request.state, "role", None)
    user_id = getattr(request.state, "user_id", None)

    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    if user_role not in (UserRole.ADMIN.value, UserRole.SUPERADMIN.value):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin access required",
        )

    return user_id


def require_superadmin(request: Request) -> int:
    """Verify user has platform superadmin role (cross-tenant operations)."""
    user_role = getattr(request.state, "role", None)
    user_id = getattr(request.state, "user_id", None)

    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    if user_role != UserRole.SUPERADMIN.value:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Superadmin access required",
        )

    return user_id


@router.get("", response_model=APIResponse[List[TenantResponse]])
async def list_tenants(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    search: Optional[str] = Query(None, max_length=100),
):
    """
    List all tenants.
    Requires admin role for full list, otherwise returns only user's tenant.
    """
    user_role = getattr(request.state, "role", None)
    tenant_id = getattr(request.state, "tenant_id", None)

    query = select(Tenant).where(Tenant.is_deleted == False)

    # Non-admin users can only see their own tenant
    if user_role not in (UserRole.ADMIN.value, UserRole.SUPERADMIN.value):
        query = query.where(Tenant.id == tenant_id)

    # Search filter
    if search:
        query = query.where(
            (Tenant.name.ilike(f"%{search}%")) | (Tenant.slug.ilike(f"%{search}%"))
        )

    query = query.offset(skip).limit(limit)
    result = await db.execute(query)
    tenants = result.scalars().all()

    return APIResponse(
        success=True,
        data=[
            TenantResponse(
                id=t.id,
                name=t.name,
                slug=t.slug,
                domain=t.domain,
                plan=t.plan,
                plan_expires_at=t.plan_expires_at,
                max_users=t.max_users,
                max_campaigns=t.max_campaigns,
                settings=t.settings or {},
                feature_flags=t.feature_flags or {},
                created_at=t.created_at,
                updated_at=t.updated_at,
            )
            for t in tenants
        ],
    )


@router.get("/current", response_model=APIResponse[TenantResponse])
async def get_current_tenant(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
):
    """Get the current user's tenant."""
    tenant_id = getattr(request.state, "tenant_id", None)

    if not tenant_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    return APIResponse(
        success=True,
        data=TenantResponse(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            domain=tenant.domain,
            plan=tenant.plan,
            plan_expires_at=tenant.plan_expires_at,
            max_users=tenant.max_users,
            max_campaigns=tenant.max_campaigns,
            settings=tenant.settings or {},
            feature_flags=tenant.feature_flags or {},
            created_at=tenant.created_at,
            updated_at=tenant.updated_at,
        ),
    )


@router.get("/{tenant_id}", response_model=APIResponse[TenantResponse])
async def get_tenant(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Get a specific tenant by ID."""
    user_role = getattr(request.state, "role", None)
    user_tenant_id = getattr(request.state, "tenant_id", None)

    # Non-admin can only view their own tenant
    if user_role != UserRole.SUPERADMIN.value and tenant_id != user_tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )

    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    return APIResponse(
        success=True,
        data=TenantResponse(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            domain=tenant.domain,
            plan=tenant.plan,
            plan_expires_at=tenant.plan_expires_at,
            max_users=tenant.max_users,
            max_campaigns=tenant.max_campaigns,
            settings=tenant.settings or {},
            feature_flags=tenant.feature_flags or {},
            created_at=tenant.created_at,
            updated_at=tenant.updated_at,
        ),
    )


@router.post(
    "", response_model=APIResponse[TenantResponse], status_code=status.HTTP_201_CREATED
)
async def create_tenant(
    request: Request,
    tenant_data: TenantCreate,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Create a new tenant.
    Requires superadmin role (platform-level cross-tenant operation).
    """
    require_superadmin(request)

    # Check for duplicate slug
    result = await db.execute(select(Tenant).where(Tenant.slug == tenant_data.slug))
    existing = result.scalar_one_or_none()

    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Tenant with slug '{tenant_data.slug}' already exists",
        )

    # Set plan limits based on plan type
    plan_limits = {
        "free": {"max_users": 5, "max_campaigns": 10},
        "starter": {"max_users": 10, "max_campaigns": 50},
        "professional": {"max_users": 25, "max_campaigns": 200},
        "enterprise": {"max_users": 100, "max_campaigns": 1000},
    }

    limits = plan_limits.get(tenant_data.plan, plan_limits["free"])

    # Create tenant
    tenant = Tenant(
        name=tenant_data.name,
        slug=tenant_data.slug,
        domain=tenant_data.domain,
        plan=tenant_data.plan,
        max_users=limits["max_users"],
        max_campaigns=limits["max_campaigns"],
        settings={},
        feature_flags={},
    )

    db.add(tenant)
    await db.commit()
    await db.refresh(tenant)

    # Provision this tenant's PII data-encryption key (AUTH-05). Non-fatal: if it
    # fails, the startup key-store init backfills it and PII falls back to the
    # legacy global-derived key (dual-read) in the meantime.
    try:
        from app.core.pii_keys import ensure_tenant_dek

        await ensure_tenant_dek(tenant.id, db)
        await db.commit()
    except Exception as e:
        await db.rollback()
        logger.warning("tenant_dek_provision_failed", tenant_id=tenant.id, error=str(e))

    logger.info(f"Tenant created: {tenant.slug} (ID: {tenant.id})")

    return APIResponse(
        success=True,
        data=TenantResponse(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            domain=tenant.domain,
            plan=tenant.plan,
            plan_expires_at=tenant.plan_expires_at,
            max_users=tenant.max_users,
            max_campaigns=tenant.max_campaigns,
            settings=tenant.settings or {},
            feature_flags=tenant.feature_flags or {},
            created_at=tenant.created_at,
            updated_at=tenant.updated_at,
        ),
        message="Tenant created successfully",
    )


@router.patch("/{tenant_id}", response_model=APIResponse[TenantResponse])
async def update_tenant(
    request: Request,
    tenant_id: int,
    update_data: TenantUpdate,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Update a tenant.
    Admin can update any tenant, managers can update their own tenant.
    """
    user_role = getattr(request.state, "role", None)
    user_tenant_id = getattr(request.state, "tenant_id", None)

    # Check permissions
    if user_role not in [
        UserRole.ADMIN.value,
        UserRole.SUPERADMIN.value,
        UserRole.MANAGER.value,
    ]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin or manager access required",
        )

    # Non-admin can only update their own tenant
    if user_role != UserRole.SUPERADMIN.value and tenant_id != user_tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )

    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    # Update fields — whitelist allowed fields to prevent mass assignment
    ALLOWED_FIELDS = {
        "name",
        "slug",
        "domain",
        "plan",
        "plan_expires_at",
        "max_users",
        "max_campaigns",
        "settings",
        "logo_url",
    }
    update_dict = update_data.model_dump(exclude_unset=True)

    for field, value in update_dict.items():
        if field in ALLOWED_FIELDS and hasattr(tenant, field):
            setattr(tenant, field, value)

    await db.commit()

    logger.info(f"Tenant updated: {tenant.slug} (ID: {tenant.id})")

    return APIResponse(
        success=True,
        data=TenantResponse(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            domain=tenant.domain,
            plan=tenant.plan,
            plan_expires_at=tenant.plan_expires_at,
            max_users=tenant.max_users,
            max_campaigns=tenant.max_campaigns,
            settings=tenant.settings or {},
            feature_flags=tenant.feature_flags or {},
            created_at=tenant.created_at,
            updated_at=tenant.updated_at,
        ),
        message="Tenant updated successfully",
    )


@router.delete("/{tenant_id}", response_model=APIResponse[None])
async def delete_tenant(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Soft delete a tenant and end its users' access.
    Requires superadmin role (platform-level cross-tenant operation).
    """
    require_superadmin(request)

    user_tenant_id = getattr(request.state, "tenant_id", None)

    # Prevent self-deletion
    if tenant_id == user_tenant_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete your own tenant",
        )

    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    # Soft delete
    tenant.is_deleted = True
    await db.commit()

    # Sign-in, refresh, API keys and get_current_user read is_deleted. Routes
    # that trust the token alone need the live tokens revoked. Best effort, as
    # in users._end_sessions: the deletion is committed, and without Redis
    # those tokens still expire within access_token_expire_minutes.
    try:
        await revoke_tenant_tokens(tenant_id)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.error(
            "tenant_session_revocation_failed",
            tenant_id=tenant_id,
            error_type=type(exc).__name__,
        )

    logger.info(f"Tenant deleted: {tenant.slug} (ID: {tenant.id})")

    return APIResponse(
        success=True,
        message="Tenant deleted successfully",
    )


@router.get("/{tenant_id}/users", response_model=APIResponse[dict])
async def get_tenant_users(
    request: Request,
    tenant_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Get users count and list for a tenant.
    """
    user_role = getattr(request.state, "role", None)
    user_tenant_id = getattr(request.state, "tenant_id", None)

    # Non-admin can only view their own tenant
    if user_role != UserRole.SUPERADMIN.value and tenant_id != user_tenant_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied",
        )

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

    # Get user count
    count_result = await db.execute(
        select(func.count(User.id)).where(
            User.tenant_id == tenant_id, User.is_deleted == False
        )
    )
    user_count = count_result.scalar()

    return APIResponse(
        success=True,
        data={
            "tenant_id": tenant_id,
            "user_count": user_count,
            "max_users": tenant.max_users,
            "slots_available": tenant.max_users - user_count,
        },
    )


@router.patch("/{tenant_id}/plan", response_model=APIResponse[TenantResponse])
async def update_tenant_plan(
    request: Request,
    tenant_id: int,
    plan: str = Query(..., pattern="^(free|starter|professional|enterprise)$"),
    db: AsyncSession = Depends(get_async_session),
):
    """
    Update tenant subscription plan.
    Requires superadmin role (platform-level cross-tenant operation).
    """
    require_superadmin(request)

    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    # Update plan and limits
    plan_limits = {
        "free": {"max_users": 5, "max_campaigns": 10},
        "starter": {"max_users": 10, "max_campaigns": 50},
        "professional": {"max_users": 25, "max_campaigns": 200},
        "enterprise": {"max_users": 100, "max_campaigns": 1000},
    }

    limits = plan_limits[plan]
    tenant.plan = plan
    tenant.max_users = limits["max_users"]
    tenant.max_campaigns = limits["max_campaigns"]

    await db.commit()

    logger.info(f"Tenant plan updated: {tenant.slug} -> {plan}")

    return APIResponse(
        success=True,
        data=TenantResponse(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            domain=tenant.domain,
            plan=tenant.plan,
            plan_expires_at=tenant.plan_expires_at,
            max_users=tenant.max_users,
            max_campaigns=tenant.max_campaigns,
            settings=tenant.settings or {},
            feature_flags=tenant.feature_flags or {},
            created_at=tenant.created_at,
            updated_at=tenant.updated_at,
        ),
        message=f"Plan updated to {plan}",
    )


class FeatureFlagsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="allow")


@router.patch("/{tenant_id}/features", response_model=APIResponse[TenantResponse])
async def update_tenant_features(
    request: Request,
    tenant_id: int,
    feature_flags: FeatureFlagsUpdateRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Update tenant feature flags.
    Requires superadmin role (platform-level cross-tenant operation).
    """
    require_superadmin(request)

    result = await db.execute(
        select(Tenant).where(Tenant.id == tenant_id, Tenant.is_deleted == False)
    )
    tenant = result.scalar_one_or_none()

    if not tenant:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Tenant not found",
        )

    # Validate and merge feature flags
    KNOWN_FEATURE_FLAGS = {
        "competitor_intel",
        "what_if_simulator",
        "automation_rules",
        "gdpr_compliance",
        "advanced_analytics",
        "custom_integrations",
        "white_label",
        "api_access",
        "sso",
        "audit_logs",
    }
    current_flags = tenant.feature_flags or {}
    for key, value in feature_flags.model_dump().items():
        if key not in KNOWN_FEATURE_FLAGS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown feature flag: {key}. Allowed: {', '.join(sorted(KNOWN_FEATURE_FLAGS))}",
            )
        if not isinstance(value, bool):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Feature flag '{key}' must be a boolean value",
            )
        current_flags[key] = value
    tenant.feature_flags = current_flags

    await db.commit()

    logger.info(f"Tenant features updated: {tenant.slug}")

    return APIResponse(
        success=True,
        data=TenantResponse(
            id=tenant.id,
            name=tenant.name,
            slug=tenant.slug,
            domain=tenant.domain,
            plan=tenant.plan,
            plan_expires_at=tenant.plan_expires_at,
            max_users=tenant.max_users,
            max_campaigns=tenant.max_campaigns,
            settings=tenant.settings or {},
            feature_flags=tenant.feature_flags or {},
            created_at=tenant.created_at,
            updated_at=tenant.updated_at,
        ),
        message="Feature flags updated",
    )
