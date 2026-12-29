# =============================================================================
# Stratum AI - Refresh tokens honour the revocation cutoff
# =============================================================================
"""Ending a user's sessions must end their refresh tokens too.

``revoke_user_tokens`` stores a per-user cutoff that refuses every token
issued before it. The cutoff used to expire after the access-token lifetime
(30 minutes), but refresh tokens live for days: a user deactivated and later
reactivated got every refresh token from before the deactivation back,
including a stolen one. The refresh endpoint also skipped the revocation check
when Redis was unreachable instead of refusing.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

import asyncio

import pytest
import pytest_asyncio
import redis.exceptions
from sqlalchemy import update

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_REFRESH = "/api/v1/auth/refresh"


@pytest_asyncio.fixture
async def member(db_session, test_tenant) -> dict:
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    email = "cutoff-member@example.com"
    user = User(
        tenant_id=test_tenant["id"],
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("Testpassword123"),
        full_name=encrypt_pii("Cutoff Member"),
        role=UserRole.ANALYST,
        is_active=True,
        is_verified=True,
    )
    db_session.add(user)
    await db_session.flush()
    return {"id": user.id}


async def _clear_cutoff(user_id: int) -> None:
    from app.core.security import USER_REVOCATION_PREFIX, get_redis_pool

    client = await get_redis_pool()
    await client.delete(f"{USER_REVOCATION_PREFIX}{user_id}")


async def test_user_cutoff_outlives_every_refresh_token(member):
    """The cutoff must last as long as a refresh token issued before it."""
    from app.core.config import settings
    from app.core.security import (
        USER_REVOCATION_PREFIX,
        get_redis_pool,
        revoke_user_tokens,
    )

    try:
        await revoke_user_tokens(member["id"])
        client = await get_redis_pool()
        ttl = await client.ttl(f"{USER_REVOCATION_PREFIX}{member['id']}")
        refresh_lifetime = settings.refresh_token_expire_days * 24 * 3600
        assert ttl >= refresh_lifetime - 60, ttl
    finally:
        await _clear_cutoff(member["id"])


async def test_tenant_cutoff_outlives_every_refresh_token(test_tenant):
    from app.core.config import settings
    from app.core.security import (
        TENANT_REVOCATION_PREFIX,
        get_redis_pool,
        revoke_tenant_tokens,
    )

    key = f"{TENANT_REVOCATION_PREFIX}{test_tenant['id']}"
    client = await get_redis_pool()
    try:
        await revoke_tenant_tokens(test_tenant["id"])
        ttl = await client.ttl(key)
        assert ttl >= settings.refresh_token_expire_days * 24 * 3600 - 60, ttl
    finally:
        await client.delete(key)


async def test_reactivated_user_cannot_use_refresh_token_from_before(
    client, db_session, member
):
    """Deactivate, reactivate: the old refresh token stays dead.

    This passes before the fix too, because it runs inside the old 30-minute
    window; the TTL tests above are what pin the window to the refresh
    lifetime. It guards the whole flow against regressions.
    """
    from app.base_models import User
    from app.core.security import create_refresh_token, revoke_user_tokens

    old_refresh = create_refresh_token(subject=member["id"])
    # iat is whole seconds; make the cutoff land in a later second.
    await asyncio.sleep(1.1)
    try:
        await db_session.execute(
            update(User).where(User.id == member["id"]).values(is_active=False)
        )
        await db_session.flush()
        await revoke_user_tokens(member["id"])
        await db_session.execute(
            update(User).where(User.id == member["id"]).values(is_active=True)
        )
        await db_session.flush()

        resp = await client.post(_REFRESH, json={"refresh_token": old_refresh})
        assert resp.status_code == 401, resp.text
        assert "access_token" not in resp.text

    finally:
        await _clear_cutoff(member["id"])


@pytest.mark.parametrize(
    "error",
    [
        ConnectionError("redis down"),
        redis.exceptions.ConnectionError("redis down"),
        redis.exceptions.TimeoutError("redis slow"),
    ],
    ids=["builtin", "redis-connection", "redis-timeout"],
)
async def test_refresh_refuses_when_revocation_cannot_be_checked(
    client, member, monkeypatch, error
):
    """No revocation check, no new tokens (matches TenantMiddleware's 503)."""
    from app.core.security import create_refresh_token

    async def unavailable(_payload, _token):
        raise error

    monkeypatch.setattr("app.core.security.is_token_blacklisted", unavailable)
    token = create_refresh_token(subject=member["id"])
    resp = await client.post(_REFRESH, json={"refresh_token": token})
    assert resp.status_code == 503, resp.text
    assert "access_token" not in resp.text


async def test_password_reset_ends_existing_refresh_tokens(client, member):
    """A reset is how a victim locks out a thief: old sessions must end."""
    import hashlib

    from app.api.v1.endpoints.auth import PASSWORD_RESET_PREFIX, get_redis_client
    from app.core.security import create_refresh_token

    stolen = create_refresh_token(subject=member["id"])
    await asyncio.sleep(1.1)  # iat is whole seconds; reset in a later one

    reset_token = "cutoff-reset-token"
    redis = await get_redis_client()
    await redis.setex(
        f"{PASSWORD_RESET_PREFIX}{hashlib.sha256(reset_token.encode()).hexdigest()}",
        600,
        str(member["id"]),
    )
    try:
        reset = await client.post(
            "/api/v1/auth/reset-password",
            json={"token": reset_token, "password": "AnotherPassword456"},
        )
        assert reset.status_code == 200, reset.text

        resp = await client.post(_REFRESH, json={"refresh_token": stolen})
        assert resp.status_code == 401, resp.text
        assert "access_token" not in resp.text
    finally:
        await _clear_cutoff(member["id"])
