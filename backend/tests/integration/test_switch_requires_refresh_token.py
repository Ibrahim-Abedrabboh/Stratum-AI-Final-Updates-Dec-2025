# =============================================================================
# Stratum AI - A workspace switch needs the session's refresh token
# =============================================================================
"""/auth/switch-tenant issues a fresh 7-day refresh token. It authenticated by
the access token alone, so a stolen access token (30 minutes) could be traded
for a long-lived session. The switch now also requires the session's refresh
token: genuine, the switching user's own, and still live (blacklist and the
user/tenant revocation cutoffs), claimed once. The web app already sends it.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

import asyncio
import uuid

import pytest

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_SWITCH = "/api/v1/auth/switch-tenant"


async def _setup(db):
    from app.base_models import Tenant, User, UserRole, UserTenantMembership
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    home = Tenant(name="home", slug=f"home-{uuid.uuid4().hex[:6]}", plan="professional")
    other = Tenant(
        name="other", slug=f"other-{uuid.uuid4().hex[:6]}", plan="professional"
    )
    db.add_all([home, other])
    await db.flush()
    users = []
    for _ in range(2):
        email = f"switchrt-{uuid.uuid4().hex[:8]}@example.com"
        user = User(
            tenant_id=home.id,
            email=encrypt_pii(email),
            email_hash=hash_pii_for_lookup(email),
            password_hash=get_password_hash("integration-pass-123"),
            role=UserRole.ADMIN,
            is_active=True,
            is_verified=True,
        )
        db.add(user)
        users.append(user)
    await db.flush()
    db.add(
        UserTenantMembership(
            user_id=users[0].id,
            tenant_id=other.id,
            role=UserRole.ANALYST,
            is_active=True,
        )
    )
    await db.flush()
    return users[0], users[1], home, other


def _headers(user_id, tenant_id):
    from app.core.security import create_access_token

    token = create_access_token(
        subject=user_id, additional_claims={"tenant_id": tenant_id, "role": "admin"}
    )
    return {"Authorization": f"Bearer {token}"}


async def test_switch_without_a_refresh_token_is_refused(client, db_session):
    user, _, home, other = await _setup(db_session)
    resp = await client.post(
        _SWITCH, json={"tenant_id": other.id}, headers=_headers(user.id, home.id)
    )
    assert resp.status_code == 401, resp.text
    assert "access_token" not in resp.text


async def test_switch_with_another_users_refresh_token_is_refused(client, db_session):
    from app.core.security import create_refresh_token

    user, stranger, home, other = await _setup(db_session)
    resp = await client.post(
        _SWITCH,
        json={
            "tenant_id": other.id,
            "refresh_token": create_refresh_token(subject=stranger.id),
        },
        headers=_headers(user.id, home.id),
    )
    assert resp.status_code == 401, resp.text


async def test_switch_with_an_access_token_as_refresh_token_is_refused(
    client, db_session
):
    from app.core.security import create_access_token

    user, _, home, other = await _setup(db_session)
    resp = await client.post(
        _SWITCH,
        json={
            "tenant_id": other.id,
            "refresh_token": create_access_token(subject=user.id),
        },
        headers=_headers(user.id, home.id),
    )
    assert resp.status_code == 401, resp.text


async def test_switch_with_a_refresh_token_cut_off_by_revocation_is_refused(
    client, db_session
):
    """A token from before the user's sessions were ended cannot switch."""
    from app.core.security import (
        USER_REVOCATION_PREFIX,
        create_refresh_token,
        get_redis_pool,
        revoke_user_tokens,
    )

    user, _, home, other = await _setup(db_session)
    old_refresh = create_refresh_token(subject=user.id)
    await asyncio.sleep(1.1)  # iat is whole seconds; cut off in a later second
    await revoke_user_tokens(user.id)
    await asyncio.sleep(1.1)  # the access token must postdate the cutoff
    headers = _headers(user.id, home.id)
    try:
        resp = await client.post(
            _SWITCH,
            json={"tenant_id": other.id, "refresh_token": old_refresh},
            headers=headers,
        )
        assert resp.status_code == 401, resp.text
    finally:
        client_ = await get_redis_pool()
        await client_.delete(f"{USER_REVOCATION_PREFIX}{user.id}")


async def test_switch_with_the_sessions_refresh_token_works(client, db_session):
    from app.core.security import create_refresh_token

    user, _, home, other = await _setup(db_session)
    resp = await client.post(
        _SWITCH,
        json={
            "tenant_id": other.id,
            "refresh_token": create_refresh_token(subject=user.id, tenant_id=home.id),
        },
        headers=_headers(user.id, home.id),
    )
    assert resp.status_code == 200, resp.text
