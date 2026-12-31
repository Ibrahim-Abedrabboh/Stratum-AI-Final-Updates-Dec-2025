"""Connect a workspace to Google Analytics 4 with Google sign-in.

Only read access is requested. The flow differs from the ad platforms in one
way: the public callback does not finish the connection. It hands Google's
one-time code to the dashboard, and only the signed-in admin who started the
flow can complete it. Otherwise someone could send an admin of another company
a started link and have that company's Analytics land in their own workspace.
"""

from datetime import date, datetime
from typing import Any, Optional
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import CurrentUserDep, VerifiedUserDep, require_admin
from app.base_models import AuditAction, AuditLog
from app.core.config import settings
from app.core.logging import get_logger
from app.db.session import get_async_session
from app.features.service import can_access_feature
from app.models.ga4 import GA4Connection
from app.schemas import APIResponse
from app.services.encryption import decrypt_token, encrypt_token
from app.services.ga4 import client as google
from app.services.oauth.google import GoogleOAuthService

logger = get_logger(__name__)
router = APIRouter(prefix="/oauth/ga4", tags=["Google Analytics 4"])

_admin_deps = [Depends(require_admin())]

# Where the dashboard finishes the flow (Settings, Integrations tab).
_RETURN_PATH = "/dashboard/settings/integrations"

_MESSAGES = {
    "access_revoked": "Google no longer allows this access. Connect again.",
    "property_not_accessible": "This Google account cannot read that property.",
    "google_rate_limited": "Google is limiting requests. Try again in a few minutes.",
    "google_unreachable": "Google could not be reached. Try again.",
}


class GA4OAuthState(GoogleOAuthService):
    """The shared Redis state store, under its own platform name."""

    platform = "ga4"


class GA4Status(BaseModel):
    """The connection as the dashboard shows it. Never carries tokens."""

    configured: bool
    status: str
    property_id: Optional[str] = None
    property_name: Optional[str] = None
    last_error: Optional[str] = None
    last_synced_at: Optional[datetime] = None
    last_synced_date: Optional[date] = None


class GA4Property(BaseModel):
    """A property the signed-in Google account can read."""

    id: str
    name: str
    account: str


class GA4Authorization(BaseModel):
    """Where to send the browser."""

    authorization_url: str


class GA4CompleteRequest(BaseModel):
    """What Google returned to the dashboard."""

    code: str = Field(..., min_length=1, max_length=2048)
    state: str = Field(..., min_length=1, max_length=256)


class GA4PropertyRequest(BaseModel):
    """The property to read."""

    property_id: str = Field(..., pattern=r"^[0-9]{1,20}$")


def _google_failure(exc: google.GA4Error) -> HTTPException:
    refused = isinstance(exc, google.GA4AccessError)
    return HTTPException(
        status_code=(
            status.HTTP_409_CONFLICT if refused else status.HTTP_502_BAD_GATEWAY
        ),
        detail=_MESSAGES.get(exc.code, "Google returned an error. Try again."),
    )


def _status(connection: Optional[GA4Connection]) -> GA4Status:
    if connection is None:
        return GA4Status(configured=google.is_configured(), status="disconnected")
    return GA4Status(
        configured=google.is_configured(),
        status=connection.status,
        property_id=connection.property_id,
        property_name=connection.property_name,
        last_error=connection.last_error,
        last_synced_at=connection.last_synced_at,
        last_synced_date=connection.last_synced_date,
    )


async def _connection(db: AsyncSession, tenant_id: int) -> Optional[GA4Connection]:
    return (
        await db.execute(
            select(GA4Connection).where(GA4Connection.tenant_id == tenant_id)
        )
    ).scalar_one_or_none()


async def _existing(db: AsyncSession, tenant_id: int) -> GA4Connection:
    connection = await _connection(db, tenant_id)
    if connection is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Google Analytics not connected")
    return connection


async def _require_available(db: AsyncSession, tenant_id: int) -> None:
    if not google.is_configured():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Google Analytics is not set up on this server yet",
        )
    if not await can_access_feature(db, tenant_id, "attribution_variance"):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            "Attribution variance feature is not enabled for this tenant",
        )


def _audit(
    db: AsyncSession,
    user: Any,
    action: AuditAction,
    event: str,
    property_id: Optional[str] = None,
) -> None:
    """Record the change in the same transaction as the change itself."""
    db.add(
        AuditLog(
            tenant_id=user.tenant_id,
            user_id=user.id,
            action=action,
            resource_type="ga4_connection",
            resource_id="ga4",
            new_value={"event": event, "property_id": property_id},
        )
    )


@router.get("", response_model=APIResponse[GA4Status], dependencies=_admin_deps)
async def get_ga4_status(
    current_user: CurrentUserDep, db: AsyncSession = Depends(get_async_session)
):
    """The workspace's Google Analytics connection."""
    return APIResponse(
        success=True, data=_status(await _connection(db, current_user.tenant_id))
    )


@router.post(
    "/authorize",
    response_model=APIResponse[GA4Authorization],
    dependencies=_admin_deps,
)
async def start_ga4_connection(
    current_user: VerifiedUserDep, db: AsyncSession = Depends(get_async_session)
):
    """Start sign-in: returns Google's consent page for the browser to open."""
    await _require_available(db, current_user.tenant_id)
    store = GA4OAuthState()
    try:
        state = await store.create_state(
            tenant_id=current_user.tenant_id,
            user_id=current_user.id,
            redirect_uri=settings.frontend_url,
        )
    except (RedisError, OSError) as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Could not start sign-in. Try again."
        ) from exc
    return APIResponse(
        success=True,
        data=GA4Authorization(
            authorization_url=google.authorization_url(
                state.state_token, store.get_redirect_uri()
            )
        ),
    )


@router.get("/callback")
async def ga4_callback(
    code: Optional[str] = Query(None, max_length=2048),
    state: Optional[str] = Query(None, max_length=256),
    error: Optional[str] = Query(None),
):
    """Google's redirect. Passes the code on; see the module docstring.

    It travels in the URL fragment, which browsers do not send to servers, so
    it stays out of access logs and referrers. It is useless without the
    client secret and works once.
    """
    if error or not code or not state:
        result = {"ga4_error": "denied" if error == "access_denied" else "failed"}
    else:
        result = {"ga4_code": code, "ga4_state": state}
    base = settings.frontend_url.rstrip("/")
    return RedirectResponse(
        f"{base}{_RETURN_PATH}#{urlencode(result)}",
        headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"},
    )


@router.post(
    "/complete", response_model=APIResponse[GA4Status], dependencies=_admin_deps
)
async def complete_ga4_connection(
    body: GA4CompleteRequest,
    current_user: VerifiedUserDep,
    db: AsyncSession = Depends(get_async_session),
):
    """Finish sign-in for the admin and workspace that started it."""
    tenant_id = current_user.tenant_id
    await _require_available(db, tenant_id)
    store = GA4OAuthState()
    try:
        state = await store.validate_state(body.state)
    except RedisError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Could not finish sign-in. Please try again.",
        ) from exc
    if (
        state is None
        or state.user_id != current_user.id
        or state.tenant_id != tenant_id
    ):
        logger.warning("ga4_state_rejected", tenant_id=tenant_id)
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, "Sign-in expired. Please try again."
        )

    try:
        tokens = await google.exchange_code(body.code, store.get_redirect_uri())
    except google.GA4Error as exc:
        raise _google_failure(exc) from exc
    # Google lets people untick the permission on the consent page.
    if not tokens.refresh_token or google.SCOPE not in tokens.scopes:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Analytics access was not granted. Try again and allow it.",
        )

    connection = await _connection(db, tenant_id)
    encrypted = encrypt_token(tokens.refresh_token, tenant_id)
    if connection is None:
        connection = GA4Connection(
            tenant_id=tenant_id, refresh_token_encrypted=encrypted
        )
        db.add(connection)
    else:
        connection.refresh_token_encrypted = encrypted
    connection.connected_by_user_id = current_user.id
    connection.last_error = None

    # Reconnecting keeps the property only if this Google account can read it.
    if connection.property_id:
        try:
            readable = {
                p["id"] for p in await google.list_properties(tokens.access_token)
            }
        except google.GA4Error:
            readable = set()
        if connection.property_id not in readable:
            connection.property_id = connection.property_name = None
    connection.status = "connected" if connection.property_id else "pending_property"

    _audit(
        db, current_user, AuditAction.CREATE, "ga4_signed_in", connection.property_id
    )
    await db.commit()
    return APIResponse(success=True, data=_status(connection))


@router.get(
    "/properties",
    response_model=APIResponse[list[GA4Property]],
    dependencies=_admin_deps,
)
async def list_ga4_properties(
    current_user: CurrentUserDep, db: AsyncSession = Depends(get_async_session)
):
    """The properties to choose from."""
    connection = await _existing(db, current_user.tenant_id)
    try:
        access = await google.access_token_from(
            decrypt_token(connection.refresh_token_encrypted, current_user.tenant_id)
        )
        properties = await google.list_properties(access)
    except google.GA4Error as exc:
        raise _google_failure(exc) from exc
    return APIResponse(success=True, data=[GA4Property(**p) for p in properties])


@router.put(
    "/property", response_model=APIResponse[GA4Status], dependencies=_admin_deps
)
async def choose_ga4_property(
    body: GA4PropertyRequest,
    current_user: VerifiedUserDep,
    db: AsyncSession = Depends(get_async_session),
):
    """Choose the property to read, from those the Google account can read."""
    await _require_available(db, current_user.tenant_id)
    connection = await _existing(db, current_user.tenant_id)
    try:
        access = await google.access_token_from(
            decrypt_token(connection.refresh_token_encrypted, current_user.tenant_id)
        )
        chosen = next(
            (
                p
                for p in await google.list_properties(access)
                if p["id"] == body.property_id
            ),
            None,
        )
    except google.GA4Error as exc:
        raise _google_failure(exc) from exc
    if chosen is None:
        raise _google_failure(google.GA4AccessError("property_not_accessible"))

    if connection.property_id != body.property_id:
        connection.last_synced_at = connection.last_synced_date = None
    connection.property_id = body.property_id
    connection.property_name = chosen["name"][:255]
    connection.status = "connected"
    connection.last_error = None
    _audit(
        db, current_user, AuditAction.UPDATE, "ga4_property_chosen", body.property_id
    )
    await db.commit()
    return APIResponse(success=True, data=_status(connection))


@router.delete("", response_model=APIResponse[GA4Status], dependencies=_admin_deps)
async def disconnect_ga4(
    current_user: VerifiedUserDep, db: AsyncSession = Depends(get_async_session)
):
    """Withdraw access at Google and forget the connection."""
    connection = await _existing(db, current_user.tenant_id)
    try:
        await google.revoke(
            decrypt_token(connection.refresh_token_encrypted, current_user.tenant_id)
        )
    except (google.GA4Error, ValueError):
        # Already revoked, or Google is down. Deleting the token still ends it.
        logger.warning("ga4_revoke_failed", tenant_id=current_user.tenant_id)
    _audit(
        db,
        current_user,
        AuditAction.DELETE,
        "ga4_disconnected",
        connection.property_id,
    )
    await db.delete(connection)
    await db.commit()
    return APIResponse(success=True, data=_status(None))
