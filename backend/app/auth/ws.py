# =============================================================================
# Stratum AI - WebSocket authorization
# =============================================================================
"""
Authorize ``/ws`` connections, when they open and while they stay open. The
event stream (``GET /api/v1/events/stream``) uses the same checks.

``TenantMiddleware`` and ``get_current_user`` only see HTTP requests, so the
WebSocket has to repeat their checks itself: token type, revocation, and the
account as the database has it now. A socket also outlives the request that
opened it, so the same check runs again on a timer. Without that, a socket
opened before a sign-out or removal would keep receiving tenant data.

Every failure is fail closed, including Redis or the database being
unreachable: no revocation check, no stream.
"""

import asyncio
import random
import time
from dataclasses import dataclass
from typing import Any, Optional

from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.core.logging import get_logger
from app.core.security import decode_token, is_token_blacklisted
from app.core.websocket import WebSocketManager
from app.db.auth_lookup import (
    account_in_live_tenant,
    membership_tenant_ids,
    scope_to_user,
)
from app.db.session import async_session_context
from app.db.tenant_context import tenant_scope
from app.models import Tenant, User, UserRole

logger = get_logger(__name__)

# Close codes. 4001 means "sign in again"; 1013 (RFC 6455 registry, "try again
# later") means the check could not be made, so the same token may work soon.
WS_CLOSE_UNAUTHORIZED = 4001
WS_CLOSE_TRY_AGAIN = 1013

# Longest gap between checks. A revoked session can therefore keep an open
# socket for this long plus WS_CHECK_TIMEOUT_SECONDS if the last check hangs.
WS_RECHECK_SECONDS = 30.0
# A check that hangs must not keep the socket authorized.
WS_CHECK_TIMEOUT_SECONDS = 10.0


class WSAuthError(Exception):
    """The connection is not, or is no longer, authorized."""

    def __init__(self, reason: str, code: int = WS_CLOSE_UNAUTHORIZED) -> None:
        super().__init__(reason)
        self.reason = reason
        self.code = code


@dataclass(frozen=True)
class WSIdentity:
    """Who a socket belongs to, as verified against the database."""

    user_id: int
    tenant_id: Optional[int]
    expires_at: float


def resolve_ws_tenant(
    payload: dict[str, Any], requested_tenant: Optional[int]
) -> Optional[int]:
    """
    Resolve the tenant for a WebSocket connection from the VERIFIED token (TEN-001).

    The client-supplied ``?tenant_id=`` query param is not trusted: a
    non-superadmin is always pinned to their token's ``tenant_id``, so it is
    impossible to subscribe to another tenant's real-time stream by spoofing
    the param. Only a superadmin may explicitly target a different tenant.

    This reads the token's role claim only; :func:`authorize_ws_token` then
    checks the result against the user's current role and memberships.
    """
    token_tenant = payload.get("tenant_id")
    if payload.get("role") == "superadmin" and requested_tenant is not None:
        return requested_tenant
    return token_tenant


async def authorize_ws_token(
    token: str, requested_tenant: Optional[int] = None
) -> WSIdentity:
    """Check that ``token`` may stream its tenant's events right now.

    Raises:
        WSAuthError: If it may not, or if that cannot be verified.
    """
    try:
        async with asyncio.timeout(WS_CHECK_TIMEOUT_SECONDS):
            return await _authorize(token, requested_tenant)
    except (RedisError, SQLAlchemyError, OSError, TimeoutError) as exc:
        # redis.exceptions.ConnectionError is not the builtin ConnectionError,
        # hence RedisError by name.
        logger.error("websocket_auth_check_unavailable", error=type(exc).__name__)
        raise WSAuthError(
            "Authentication service temporarily unavailable", WS_CLOSE_TRY_AGAIN
        ) from exc


async def _authorize(token: str, requested_tenant: Optional[int]) -> WSIdentity:
    payload = decode_token(token)
    if payload is None:
        raise WSAuthError("Invalid or expired token")
    if payload.get("type") != "access":
        raise WSAuthError("Invalid token type")
    try:
        user_id = int(payload["sub"])
        expires_at = float(payload["exp"])
    except (KeyError, TypeError, ValueError) as exc:
        raise WSAuthError("Invalid or expired token") from exc

    if await is_token_blacklisted(payload, token):
        raise WSAuthError("Session has ended")

    tenant_id = resolve_ws_tenant(payload, requested_tenant)

    # The block restores the caller's tenant context when it ends.
    with tenant_scope(None):
        async with async_session_context() as db:
            await scope_to_user(db, user_id)
            user = (
                await db.execute(
                    select(User.tenant_id, User.role).where(
                        User.id == user_id,
                        User.is_deleted == False,  # noqa: E712
                        User.is_active == True,  # noqa: E712
                        account_in_live_tenant(),
                    )
                )
            ).one_or_none()
            if user is None:
                raise WSAuthError("Account is not active")

            # Both must agree: the claim, because a superadmin who switched
            # into a tenant holds that tenant's role; the database, because a
            # demoted superadmin still holds the old claim.
            is_superadmin = (
                payload.get("role") == UserRole.SUPERADMIN.value
                and user.role == UserRole.SUPERADMIN
            )
            if not is_superadmin and tenant_id != user.tenant_id:
                if tenant_id is None or tenant_id not in await membership_tenant_ids(
                    db, user_id
                ):
                    raise WSAuthError("No access to this tenant")
                visited = await db.get(Tenant, tenant_id)
                if visited is None or visited.is_deleted:
                    raise WSAuthError("No access to this tenant")

    return WSIdentity(user_id=user_id, tenant_id=tenant_id, expires_at=expires_at)


async def next_recheck(
    token: str, requested_tenant: Optional[int], expires_at: float
) -> Optional[WSAuthError]:
    """Wait until the next check is due, run it, and return why access ended.

    Returns None while the token may keep streaming. Never raises an ordinary
    error: a caller that died here would leave a stream nothing checks, so an
    unexpected failure ends access as well.
    """
    # Jittered, so connections that reconnected together after a deploy do not
    # all check at once and exhaust the shared Redis pool.
    interval = WS_RECHECK_SECONDS * random.uniform(0.7, 1.0)
    await asyncio.sleep(max(0.05, min(interval, expires_at - time.time())))
    try:
        await authorize_ws_token(token, requested_tenant)
    except WSAuthError as exc:
        return exc
    except Exception as exc:  # noqa: BLE001 - see docstring
        logger.exception("stream_recheck_failed", error=type(exc).__name__)
        return WSAuthError("Authentication check failed", WS_CLOSE_TRY_AGAIN)
    return None


async def close_when_unauthorized(
    manager: WebSocketManager,
    client_id: str,
    token: str,
    requested_tenant: Optional[int],
    expires_at: float,
) -> None:
    """Re-authorize an open socket on a timer; close it on the first failure.

    Runs as one task per connection and returns once the socket is closed. The
    token's own expiry ends the socket too, as it ends HTTP access.
    """
    ended = None
    while ended is None:
        ended = await next_recheck(token, requested_tenant, expires_at)

    logger.info(
        "websocket_authorization_ended", client_id=client_id, reason=ended.reason
    )
    await manager.disconnect(client_id, code=ended.code, reason=ended.reason)
