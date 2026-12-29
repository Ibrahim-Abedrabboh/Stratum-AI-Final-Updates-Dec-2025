# =============================================================================
# Stratum AI - Refresh-token revocation without an access token
# =============================================================================
"""``POST /auth/revoke`` ends a refresh token without needing an access token.

The web app logs users out after 30-60 minutes idle, by which time the
30-minute access token has usually expired. ``/auth/logout`` sits behind
TenantMiddleware and refuses an expired access token, so an idle logout could
not revoke the refresh token left in the browser. Holding a refresh token is
enough to use it, so it is also enough to end it.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

import pytest
import redis.exceptions
from sqlalchemy import select

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_REVOKE = "/api/v1/auth/revoke"
_REFRESH = "/api/v1/auth/refresh"


async def test_revoke_needs_no_access_token(client, test_user):
    from app.core.security import create_refresh_token

    refresh = create_refresh_token(subject=test_user["id"])
    resp = await client.post(_REVOKE, json={"refresh_token": refresh})
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True

    reuse = await client.post(_REFRESH, json={"refresh_token": refresh})
    assert reuse.status_code == 401, reuse.text
    assert "revoked" in reuse.json()["detail"].lower()


async def test_revoke_is_audited_as_logout(client, db_session, test_user):
    from app.base_models import AuditAction, AuditLog
    from app.core.security import create_refresh_token

    refresh = create_refresh_token(subject=test_user["id"])
    resp = await client.post(_REVOKE, json={"refresh_token": refresh})
    assert resp.status_code == 200, resp.text

    rows = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.user_id == test_user["id"],
                    AuditLog.action == AuditAction.LOGOUT,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 1
    assert rows[0].tenant_id == test_user["tenant_id"]


async def test_revoke_does_not_accept_an_access_token(client, test_user):
    """Only refresh tokens; an access token in the body is left alone."""
    from app.core.security import (
        create_access_token,
        decode_token,
        is_token_blacklisted,
    )

    access = create_access_token(
        subject=test_user["id"],
        additional_claims={"tenant_id": test_user["tenant_id"], "role": "admin"},
    )
    resp = await client.post(_REVOKE, json={"refresh_token": access})
    assert resp.status_code == 200, resp.text
    assert not await is_token_blacklisted(decode_token(access), access)


async def test_revoke_with_garbage_gives_the_same_answer(client):
    """No oracle: an invalid token gets the same reply as a valid one."""
    resp = await client.post(_REVOKE, json={"refresh_token": "not.a.jwt"})
    assert resp.status_code == 200, resp.text
    assert resp.json()["success"] is True


async def test_revoke_requires_a_token(client):
    resp = await client.post(_REVOKE, json={})
    assert resp.status_code == 422, resp.text


async def test_revoke_reports_when_redis_is_down(client, test_user, monkeypatch):
    """The caller is told to retry, never that an unrevoked token was ended."""
    from app.core.security import create_refresh_token

    async def unavailable(_token, _payload):
        raise redis.exceptions.ConnectionError("redis down")

    monkeypatch.setattr("app.api.v1.endpoints.auth.blacklist_token", unavailable)
    refresh = create_refresh_token(subject=test_user["id"])
    resp = await client.post(_REVOKE, json={"refresh_token": refresh})
    assert resp.status_code == 503, resp.text


async def test_revoke_is_rate_limited_like_refresh_on_its_own_counter():
    """Same budget as /refresh, but logouts neither use nor need the shared
    login/refresh counter (an office NAT must not block sign-outs)."""
    from app.middleware.rate_limit import RateLimitMiddleware

    limits = RateLimitMiddleware(app=lambda *a: None)._auth_limits
    revoke, refresh = limits[_REVOKE], limits["/api/v1/auth/refresh"]
    assert (revoke["rpm"], revoke["burst"]) == (refresh["rpm"], refresh["burst"])
    assert revoke.get("bucket", "auth") != refresh.get("bucket", "auth")


async def test_replaying_a_revoked_token_adds_no_audit_row(
    client, db_session, test_user
):
    """A dead token gets the usual reply but cannot fake more logouts."""
    from app.base_models import AuditAction, AuditLog
    from app.core.security import create_refresh_token

    refresh = create_refresh_token(subject=test_user["id"])
    for _ in range(3):
        resp = await client.post(_REVOKE, json={"refresh_token": refresh})
        assert resp.status_code == 200, resp.text

    rows = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.user_id == test_user["id"],
                    AuditLog.action == AuditAction.LOGOUT,
                )
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 1
    assert rows[0].resource_type == "refresh_token"
