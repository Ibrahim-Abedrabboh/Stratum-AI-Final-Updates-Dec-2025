# =============================================================================
# Stratum AI - API Keys Management Endpoints
# =============================================================================
"""
CRUD operations for API keys:
- Create new API keys
- List API keys (masked)
- Regenerate API keys
- Delete API keys
"""

import hashlib
import secrets
from datetime import UTC, datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.permissions import require_super_admin
from app.base_models import AuditAction, AuditLog
from app.core.client_ip import get_client_ip
from app.core.logging import get_logger
from app.db.session import get_async_session
from app.models import APIKey, Tenant
from app.schemas.response import APIResponse

router = APIRouter(
    prefix="/api-keys",
    tags=["API Keys"],
    dependencies=[Depends(require_super_admin)],
)
logger = get_logger(__name__)


# =============================================================================
# Pydantic Schemas
# =============================================================================


class APIKeyCreateRequest(BaseModel):
    """Request to create a new API key."""

    name: str = Field(
        ..., min_length=1, max_length=255, description="Friendly name for the key"
    )
    scopes: list[str] = Field(default=["read"], description="Permission scopes")
    expires_in_days: Optional[int] = Field(
        default=None, ge=1, le=365, description="Days until expiration"
    )


class APIKeyResponse(BaseModel):
    """API key response (masked key)."""

    id: int
    user_id: int = Field(description="The user the key acts for (its creator)")
    name: str
    key_prefix: str
    masked_key: str
    scopes: list[str]
    is_active: bool
    last_used_at: Optional[datetime]
    expires_at: Optional[datetime]
    created_at: datetime


class APIKeyCreatedResponse(BaseModel):
    """Response when creating a new API key (includes full key)."""

    id: int
    name: str
    key: str  # Full key - only shown once!
    key_prefix: str
    scopes: list[str]
    expires_at: Optional[datetime]
    created_at: datetime


class APIKeyRegenerateResponse(BaseModel):
    """Response when regenerating an API key."""

    id: int
    name: str
    key: str  # New full key - only shown once!
    key_prefix: str
    message: str


# =============================================================================
# Helper Functions
# =============================================================================


def generate_api_key(key_type: str = "live") -> tuple[str, str, str]:
    """
    Generate a new API key.
    Returns: (full_key, key_hash, key_prefix)
    """
    # Generate random key
    random_part = secrets.token_urlsafe(32)
    prefix = f"strat_{key_type}_"
    full_key = f"{prefix}{random_part}"

    # Hash for storage
    key_hash = hashlib.sha256(full_key.encode()).hexdigest()

    return full_key, key_hash, prefix


def mask_key(prefix: str) -> str:
    """Create a masked version of the key for display."""
    return f"{prefix}{'•' * 28}..."


# Superadmins (the router requires one) act across every tenant. Without this
# parameter the routes only ever saw the tenant in the caller's own token, so
# a leaked key in another workspace could not be found or stopped there.
_TargetTenant = Query(
    default=None,
    ge=1,
    le=2_147_483_647,
    description="Workspace to act in; defaults to the caller's own.",
)


async def _target_tenant(
    request: Request, db: AsyncSession, tenant_id: Optional[int]
) -> int:
    """
    The tenant a key-management request acts in.

    The caller's own tenant unless ``tenant_id`` names another live (not
    deleted) workspace. Isolation comes from the explicit ``tenant_id`` filter
    on every query: ``require_super_admin`` has verified the caller against the
    database, which lifts row-level security for the request, so the database
    no longer filters by tenant here.

    The caller's token must name a workspace of its own even when targeting
    another, as before this parameter existed; the audit middleware files the
    request under it.
    """
    user_id = getattr(request.state, "user_id", None)
    own_tenant_id = getattr(request.state, "tenant_id", None)
    if not user_id or not own_tenant_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )
    if tenant_id is None or tenant_id == own_tenant_id:
        return int(own_tenant_id)

    exists = await db.execute(
        select(Tenant.id).where(Tenant.id == tenant_id, Tenant.is_deleted.is_(False))
    )
    if exists.scalar_one_or_none() is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Workspace not found",
        )
    return tenant_id


def _audit_in_other_tenant(
    request: Request,
    db: AsyncSession,
    tenant_id: int,
    action: AuditAction,
    api_key: APIKey,
    new_value: Optional[dict] = None,
) -> None:
    """
    Record a change made from another workspace in the key's own workspace.

    The audit middleware files every request under the caller's token tenant,
    so without this row the workspace whose key was changed would have no
    record of it.
    """
    if tenant_id == getattr(request.state, "tenant_id", None):
        return
    db.add(
        AuditLog(
            tenant_id=tenant_id,
            user_id=request.state.user_id,
            action=action,
            resource_type="api_key",
            resource_id=str(api_key.id),
            old_value={"owner_id": api_key.user_id, "name": api_key.name},
            new_value=new_value,
            # Truncated to the column sizes: an oversized header must never
            # make the revocation itself fail.
            ip_address=get_client_ip(request)[:45],
            user_agent=request.headers.get("User-Agent", "")[:500] or None,
            request_id=request.headers.get("X-Request-ID", "")[:100] or None,
        )
    )


# =============================================================================
# Endpoints
# =============================================================================


@router.get("", response_model=APIResponse[list[APIKeyResponse]])
async def list_api_keys(
    request: Request,
    tenant_id: Optional[int] = _TargetTenant,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[list[APIKeyResponse]]:
    """
    List every API key in the current tenant (masked), with its owner.

    Superadmins (the router requires one) manage all keys in the tenant they
    act in, so a disabled user's keys can be found and stopped by anyone
    allowed to manage keys, not only by their creator. ``?tenant_id=`` lists
    another workspace's keys.
    """
    tenant_id = await _target_tenant(request, db, tenant_id)

    result = await db.execute(
        select(APIKey)
        .where(
            and_(
                APIKey.tenant_id == tenant_id,
            )
        )
        .order_by(APIKey.created_at.desc())
        .limit(1000)
    )
    keys = result.scalars().all()

    return APIResponse(
        success=True,
        data=[
            APIKeyResponse(
                id=key.id,
                user_id=key.user_id,
                name=key.name,
                key_prefix=key.key_prefix,
                masked_key=mask_key(key.key_prefix),
                scopes=key.scopes or [],
                is_active=key.is_active,
                last_used_at=key.last_used_at,
                expires_at=key.expires_at,
                created_at=key.created_at,
            )
            for key in keys
        ],
    )


@router.post(
    "",
    response_model=APIResponse[APIKeyCreatedResponse],
    status_code=status.HTTP_201_CREATED,
)
async def create_api_key(
    request: Request,
    body: APIKeyCreateRequest,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[APIKeyCreatedResponse]:
    """
    Create a new API key.

    IMPORTANT: The full key is only returned once. Store it securely.
    """
    user_id = getattr(request.state, "user_id", None)
    tenant_id = getattr(request.state, "tenant_id", None)

    if not user_id or not tenant_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    # Check existing key count (limit to 10 per user)
    result = await db.execute(
        select(APIKey).where(
            and_(
                APIKey.user_id == user_id,
                APIKey.tenant_id == tenant_id,
                APIKey.is_active == True,
            )
        )
    )
    existing_count = len(result.scalars().all())
    if existing_count >= 10:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Maximum of 10 active API keys allowed per user",
        )

    # Generate key
    full_key, key_hash, key_prefix = generate_api_key("live")

    # Calculate expiration
    expires_at = None
    if body.expires_in_days:
        from datetime import timedelta

        expires_at = datetime.now(UTC) + timedelta(days=body.expires_in_days)

    # Create database record
    api_key = APIKey(
        user_id=user_id,
        tenant_id=tenant_id,
        name=body.name,
        key_hash=key_hash,
        key_prefix=key_prefix,
        scopes=body.scopes,
        expires_at=expires_at,
        is_active=True,
    )

    db.add(api_key)
    await db.commit()

    logger.info(f"API key created: {api_key.id} for user {user_id}")

    return APIResponse(
        success=True,
        data=APIKeyCreatedResponse(
            id=api_key.id,
            name=api_key.name,
            key=full_key,
            key_prefix=key_prefix,
            scopes=api_key.scopes or [],
            expires_at=api_key.expires_at,
            created_at=api_key.created_at,
        ),
        message="API key created. Store this key securely - it won't be shown again.",
    )


@router.post(
    "/{key_id}/regenerate", response_model=APIResponse[APIKeyRegenerateResponse]
)
async def regenerate_api_key(
    request: Request,
    key_id: int,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[APIKeyRegenerateResponse]:
    """
    Regenerate an API key. The old key will be invalidated immediately.
    """
    user_id = getattr(request.state, "user_id", None)
    tenant_id = getattr(request.state, "tenant_id", None)

    if not user_id or not tenant_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
        )

    # Find the key
    result = await db.execute(
        select(APIKey).where(
            and_(
                APIKey.id == key_id,
                APIKey.user_id == user_id,
                APIKey.tenant_id == tenant_id,
            )
        )
    )
    api_key = result.scalar_one_or_none()

    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found",
        )

    # A deactivated key stays deactivated: regenerating used to switch it
    # back on, undoing a deactivation made during an incident. Create a new
    # key instead.
    if not api_key.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This API key is deactivated. Create a new key instead.",
        )

    # Generate new key
    full_key, key_hash, key_prefix = generate_api_key("live")

    # Update the record
    api_key.key_hash = key_hash
    api_key.key_prefix = key_prefix

    await db.commit()

    logger.info(f"API key regenerated: {api_key.id}")

    return APIResponse(
        success=True,
        data=APIKeyRegenerateResponse(
            id=api_key.id,
            name=api_key.name,
            key=full_key,
            key_prefix=key_prefix,
            message="API key regenerated. Update your integrations with the new key.",
        ),
    )


@router.delete("/{key_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_api_key(
    request: Request,
    key_id: int,
    tenant_id: Optional[int] = _TargetTenant,
    db: AsyncSession = Depends(get_async_session),
) -> None:
    """
    Delete (revoke) an API key, whoever created it.

    Acts in the caller's own workspace, or in the one named by ``?tenant_id=``;
    a change made there is also audited there.
    """
    user_id = request.state.user_id
    tenant_id = await _target_tenant(request, db, tenant_id)

    # Find the key
    result = await db.execute(
        select(APIKey).where(
            and_(
                APIKey.id == key_id,
                APIKey.tenant_id == tenant_id,
            )
        )
    )
    api_key = result.scalar_one_or_none()

    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found",
        )

    _audit_in_other_tenant(request, db, tenant_id, AuditAction.DELETE, api_key)
    await db.delete(api_key)
    await db.commit()

    logger.info(
        "api_key_deleted", key_id=key_id, owner_id=api_key.user_id, by_user_id=user_id
    )


@router.patch("/{key_id}/deactivate", response_model=APIResponse[APIKeyResponse])
async def deactivate_api_key(
    request: Request,
    key_id: int,
    tenant_id: Optional[int] = _TargetTenant,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[APIKeyResponse]:
    """
    Deactivate an API key without deleting it, whoever created it.

    Acts in the caller's own workspace, or in the one named by ``?tenant_id=``;
    a change made there is also audited there.
    """
    tenant_id = await _target_tenant(request, db, tenant_id)

    result = await db.execute(
        select(APIKey).where(
            and_(
                APIKey.id == key_id,
                APIKey.tenant_id == tenant_id,
            )
        )
    )
    api_key = result.scalar_one_or_none()

    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found",
        )

    api_key.is_active = False
    _audit_in_other_tenant(
        request, db, tenant_id, AuditAction.UPDATE, api_key, {"is_active": False}
    )
    await db.commit()

    return APIResponse(
        success=True,
        data=APIKeyResponse(
            id=api_key.id,
            user_id=api_key.user_id,
            name=api_key.name,
            key_prefix=api_key.key_prefix,
            masked_key=mask_key(api_key.key_prefix),
            scopes=api_key.scopes or [],
            is_active=api_key.is_active,
            last_used_at=api_key.last_used_at,
            expires_at=api_key.expires_at,
            created_at=api_key.created_at,
        ),
        message="API key deactivated",
    )
