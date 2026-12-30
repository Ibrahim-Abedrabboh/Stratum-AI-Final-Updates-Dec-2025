# =============================================================================
# Stratum AI - API Key Authentication
# =============================================================================
"""
Inbound API-key authentication.

The platform mints API keys (CRUD in ``endpoints/api_keys.py``) but, prior to
this module, nothing ever *validated* an inbound key — `verify_api_key` had no
production callers, so keys authenticated nothing (audit P0-4).

`get_api_key_principal` is the missing validator: it reads the ``X-API-Key``
header, looks the SHA-256 hash up against active, non-expired keys, checks
that the key's owner still has access to its tenant, records
``last_used_at``, and populates tenant context for downstream middleware.
Apply it (or ``require_api_key_scope``) to any programmatic endpoint.
"""

from datetime import datetime, timezone
from typing import Annotated, Awaitable, Callable, Optional

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import APIKeyHeader
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.core.security import hash_api_key
from app.db.session import get_async_session
from app.models import APIKey

logger = get_logger(__name__)

# Declared as a security scheme so it surfaces in the OpenAPI docs.
api_key_header = APIKeyHeader(name="X-API-Key", auto_error=False)


class APIKeyPrincipal:
    """The authenticated identity behind a valid API key."""

    def __init__(self, api_key: APIKey, owner_role: Optional[str] = None):
        self.api_key = api_key
        self.id = api_key.id
        self.tenant_id = api_key.tenant_id
        self.user_id = api_key.user_id
        self.granted_scopes = list(api_key.scopes or [])
        # Effective scopes: what the owner's current role still allows.
        self.scopes = (
            scopes_allowed_for_role(self.granted_scopes, owner_role)
            if owner_role is not None
            else list(self.granted_scopes)
        )


# Scopes each role may exercise through a key. A key keeps the scopes it was
# made with, but only those its owner's *current* role allows count, so
# demoting the owner narrows the key without anyone editing it. Unknown scopes
# need an admin-level owner.
_ADMIN_LEVEL = frozenset({"superadmin", "admin"})
_SCOPE_ROLES: dict[str, frozenset[str]] = {
    "read": frozenset({"superadmin", "admin", "manager", "analyst", "viewer"}),
    "write": frozenset({"superadmin", "admin", "manager"}),
    "admin": _ADMIN_LEVEL,
}


def scopes_allowed_for_role(granted: list[str], role: str) -> list[str]:
    """The granted scopes that ``role`` may exercise, in their stored order."""
    return [s for s in granted if role in _SCOPE_ROLES.get(s, _ADMIN_LEVEL)]


async def owner_role_for_key(
    db: AsyncSession, user_id: int, key_tenant_id: int
) -> Optional[str]:
    """The role a key's owner holds in the key's tenant now, or None.

    A key acts for its owner, so it ends when the owner's access ends: the
    account must exist, not be deleted or deactivated, and still reach the
    key's tenant. The role returned is the one that tenant sees: superadmin,
    the home-tenant role, or the membership role there. Checked on every use
    rather than by changing keys when a user changes, so every way of removing
    or narrowing access (user management, GDPR anonymisation, tenant deletion,
    demotion) is covered without each having to remember.

    Reads through the SECURITY DEFINER lookups and temporary tenant visits,
    so it works under RLS even when the owner lives in another tenant; the
    caller's tenant scope is restored afterwards.
    """
    from app.db.auth_lookup import (
        account_in_live_tenant,
        membership_tenant_ids,
        tenant_visit,
        user_tenant,
    )
    from app.models import User, UserRole, UserTenantMembership

    owner_tenant = await user_tenant(db, user_id)
    if owner_tenant is None:
        return None

    async with tenant_visit(db, owner_tenant):
        owner = (
            await db.execute(
                select(User.tenant_id, User.role).where(
                    User.id == user_id,
                    User.is_deleted == False,  # noqa: E712
                    User.is_active == True,  # noqa: E712
                    account_in_live_tenant(),
                )
            )
        ).one_or_none()
        if owner is None:
            return None
        if owner.role == UserRole.SUPERADMIN:
            return UserRole.SUPERADMIN.value
        if owner.tenant_id == key_tenant_id:
            return UserRole(owner.role).value
        if key_tenant_id not in await membership_tenant_ids(db, user_id):
            return None

    async with tenant_visit(db, key_tenant_id):
        membership_role = (
            await db.execute(
                select(UserTenantMembership.role).where(
                    UserTenantMembership.user_id == user_id,
                    UserTenantMembership.tenant_id == key_tenant_id,
                    UserTenantMembership.is_active == True,  # noqa: E712
                )
            )
        ).scalar_one_or_none()
    return UserRole(membership_role).value if membership_role is not None else None


async def get_api_key_principal(
    request: Request,
    presented_key: Annotated[Optional[str], Depends(api_key_header)],
    db: AsyncSession = Depends(get_async_session),
) -> APIKeyPrincipal:
    """
    Resolve the ``X-API-Key`` header to an authenticated principal.

    Raises 401 when the key is missing, unknown, inactive or expired, its
    tenant is deleted, or its owner no longer has access (see
    :func:`owner_role_for_key`).
    """
    invalid = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or missing API key",
        headers={"WWW-Authenticate": "ApiKey"},
    )
    if not presented_key:
        raise invalid

    key_hash = hash_api_key(presented_key)
    # Under RLS the key row is visible only inside its own tenant (migration 069).
    from app.db.auth_lookup import in_live_tenant, scope_to_api_key

    await scope_to_api_key(db, key_hash)
    result = await db.execute(
        select(APIKey).where(
            APIKey.key_hash == key_hash, in_live_tenant(APIKey.tenant_id)
        )
    )
    record = result.scalar_one_or_none()

    if record is None or not record.is_active:
        raise invalid

    owner_role = await owner_role_for_key(db, record.user_id, record.tenant_id)
    if owner_role is None:
        raise invalid

    if record.expires_at is not None:
        expires_at = record.expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at < datetime.now(timezone.utc):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="API key has expired",
                headers={"WWW-Authenticate": "ApiKey"},
            )

    # Best-effort usage stamp — never fail auth on a write hiccup.
    try:
        record.last_used_at = datetime.now(timezone.utc)
        await db.commit()
    except Exception as exc:  # noqa: BLE001 - usage stamping must not block auth
        await db.rollback()
        logger.warning("api_key_last_used_update_failed", error=str(exc))

    # Populate request state for downstream middleware / audit logging.
    # /programmatic/* bypasses TenantMiddleware (it authenticates by API key, not
    # JWT), so this dependency is the single place tenant/role context is set for
    # those requests — mirror the fields TenantMiddleware would otherwise set so
    # shared services reading request.state.role / is_superadmin don't trip.
    request.state.tenant_id = record.tenant_id
    request.state.user_id = record.user_id
    request.state.role = "api_key"
    request.state.is_superadmin = False

    # RLS phase 1: the key lookup ran before the tenant was known; scope the
    # rest of this request (and the open transaction) to the key's tenant.
    from app.db.tenant_context import apply_to_session, set_current_tenant

    set_current_tenant(record.tenant_id)
    await apply_to_session(db)

    # Bind structured-logging context for parity with JWT-authenticated requests.
    import structlog

    structlog.contextvars.bind_contextvars(
        tenant_id=record.tenant_id,
        user_id=record.user_id,
        role="api_key",
    )

    return APIKeyPrincipal(record, owner_role)


def require_api_key_scope(
    *required_scopes: str,
) -> Callable[..., Awaitable["APIKeyPrincipal"]]:
    """
    Dependency factory enforcing that the API key carries the given scope(s).

    An ``admin`` scope satisfies any requirement.
    """

    async def scope_checker(
        principal: Annotated[APIKeyPrincipal, Depends(get_api_key_principal)],
    ) -> APIKeyPrincipal:
        held = set(principal.scopes)
        if "admin" not in held and not set(required_scopes).issubset(held):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"API key missing required scope(s): {', '.join(required_scopes)}",
            )
        return principal

    return scope_checker


APIKeyPrincipalDep = Annotated[APIKeyPrincipal, Depends(get_api_key_principal)]
