# =============================================================================
# Stratum AI - Deleting a tenant ends its users' access
# =============================================================================
"""Deleting a tenant only set ``tenants.is_deleted``; its users stayed active.

They could still sign in, refresh and use live tokens, and its API keys still
worked. Each way in is checked here against a tenant that is already deleted,
plus the delete endpoint itself, which must end tokens that are already out:
routes that authenticate from ``request.state`` alone never load the user.
"""

import uuid
from contextlib import asynccontextmanager

import pytest
import pytest_asyncio
from redis.exceptions import ConnectionError as RedisConnectionError
from sqlalchemy import update

import app.auth.ws as ws_auth
from app.auth.ws import WSAuthError, authorize_ws_token
from app.base_models import Tenant, User, UserRole, UserTenantMembership
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    encrypt_pii,
    get_password_hash,
    hash_api_key,
    hash_pii_for_lookup,
)

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_PASSWORD = "integration-pass-123"
_LOGIN = "/api/v1/auth/login"
_REFRESH = "/api/v1/auth/refresh"
# The two dependencies that load the user, each named get_current_user.
_TARGETS = "/api/v1/pacing/targets"  # app.tenancy.deps
_MFA = "/api/v1/mfa/status"  # app.auth.deps
_TENANTS = "/api/v1/auth/tenants"  # authenticates from request.state alone


async def _tenant(db) -> int:
    tenant = Tenant(name="T", slug=f"t-{uuid.uuid4().hex[:10]}", plan="professional")
    db.add(tenant)
    await db.flush()
    return tenant.id


async def _user(db, tenant_id, role="admin", email=None, **values) -> tuple[int, str]:
    email = email or f"gone-{uuid.uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email, tenant_id),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash(_PASSWORD),
        role=UserRole(role),
        is_active=True,
        is_verified=True,
        **values,
    )
    db.add(user)
    await db.flush()
    return user.id, email


async def _mark_deleted(db, tenant_id) -> None:
    await db.execute(
        update(Tenant).where(Tenant.id == tenant_id).values(is_deleted=True)
    )


def _token(user_id, tenant_id, role="admin") -> str:
    return create_access_token(
        user_id, additional_claims={"tenant_id": tenant_id, "role": role}
    )


def _bearer(token) -> dict:
    return {"Authorization": f"Bearer {token}"}


@pytest_asyncio.fixture
async def gone(db_session):
    """An admin whose tenant is deleted, with no revocation marker in Redis."""
    tenant_id = await _tenant(db_session)
    user_id, email = await _user(db_session, tenant_id)
    await _mark_deleted(db_session, tenant_id)
    return {"tenant_id": tenant_id, "user_id": user_id, "email": email}


async def _login(client, email):
    return await client.post(_LOGIN, json={"email": email, "password": _PASSWORD})


async def test_cannot_sign_in(client, gone):
    assert (await _login(client, gone["email"])).status_code == 401


async def test_cannot_finish_an_mfa_sign_in(client, db_session, gone):
    await db_session.execute(
        update(User).where(User.id == gone["user_id"]).values(totp_enabled=True)
    )
    challenge = create_access_token(
        gone["user_id"], additional_claims={"type": "mfa_challenge"}
    )
    resp = await client.post(
        f"{_LOGIN}/mfa", json={"mfa_token": challenge, "code": "123456"}
    )
    assert resp.status_code == 401
    assert "MFA session" in resp.text, "refused before the code is even checked"


async def test_cannot_refresh(client, gone):
    token = create_refresh_token(gone["user_id"])
    resp = await client.post(_REFRESH, json={"refresh_token": token})
    assert resp.status_code == 401


@pytest.mark.parametrize("route", [_TARGETS, _MFA])
async def test_live_token_is_refused_where_the_user_is_loaded(
    client, db_session, gone, route
):
    live = await _tenant(db_session)
    user_id, _ = await _user(db_session, live)
    allowed = await client.get(route, headers=_bearer(_token(user_id, live)))
    assert allowed.status_code == 200, allowed.text

    token = _token(gone["user_id"], gone["tenant_id"])
    assert (await client.get(route, headers=_bearer(token))).status_code == 401


async def test_cannot_switch_to_another_tenant(client, db_session, gone):
    other = await _tenant(db_session)
    db_session.add(
        UserTenantMembership(
            user_id=gone["user_id"], tenant_id=other, role=UserRole.ADMIN
        )
    )
    await db_session.flush()
    resp = await client.post(
        "/api/v1/auth/switch-tenant",
        json={"tenant_id": other},
        headers=_bearer(_token(gone["user_id"], gone["tenant_id"])),
    )
    assert resp.status_code in (401, 403)


async def test_api_key_stops_working(client, db_session, gone):
    from app.models import APIKey

    key = f"key-{uuid.uuid4().hex}"
    db_session.add(
        APIKey(
            tenant_id=gone["tenant_id"],
            user_id=gone["user_id"],
            name="k",
            key_hash=hash_api_key(key),
            key_prefix=key[:8],
            scopes=["read"],
            is_active=True,
        )
    )
    await db_session.flush()
    resp = await client.get("/api/v1/programmatic/whoami", headers={"X-API-Key": key})
    assert resp.status_code == 401


@pytest.mark.parametrize("deleted", ["home", "visited"])
async def test_stream_is_refused(db_session, monkeypatch, deleted):
    @asynccontextmanager
    async def session_context():
        yield db_session

    monkeypatch.setattr(ws_auth, "async_session_context", session_context)
    home, visited = await _tenant(db_session), await _tenant(db_session)
    user_id, _ = await _user(db_session, home)
    db_session.add(
        UserTenantMembership(user_id=user_id, tenant_id=visited, role=UserRole.ADMIN)
    )
    await db_session.flush()
    token = _token(user_id, visited)
    assert (await authorize_ws_token(token)).tenant_id == visited

    await _mark_deleted(db_session, home if deleted == "home" else visited)
    with pytest.raises(WSAuthError):
        await authorize_ws_token(token)


async def test_same_email_still_signs_in_to_its_live_tenant(client, db_session, gone):
    live = await _tenant(db_session)
    user_id, email = await _user(db_session, live, email=gone["email"])
    resp = await _login(client, email)
    assert resp.status_code == 200, resp.text
    token = resp.json()["data"]["access_token"]
    assert decode_token(token)["sub"] == str(user_id)
    resp = await client.get(_TARGETS, headers=_bearer(token))
    assert resp.status_code == 200, resp.text


async def test_superadmin_is_not_locked_out_by_their_home_tenant(client, db_session):
    home = await _tenant(db_session)
    _, email = await _user(db_session, home, role="superadmin")
    await _mark_deleted(db_session, home)
    resp = await _login(client, email)
    assert resp.status_code == 200, resp.text
    resp = await client.get(
        _TARGETS, headers=_bearer(resp.json()["data"]["access_token"])
    )
    assert resp.status_code == 200, resp.text


async def _delete(client, tenant_id, superadmin_headers):
    resp = await client.delete(
        f"/api/v1/tenants/{tenant_id}", headers=superadmin_headers
    )
    assert resp.status_code == 200, resp.text


async def test_deleting_a_tenant_ends_tokens_already_issued(
    client, db_session, superadmin_headers
):
    doomed, other = await _tenant(db_session), await _tenant(db_session)
    member, _ = await _user(db_session, doomed)
    bystander, _ = await _user(db_session, other)
    # A visitor's home is elsewhere: only their session in this tenant ends.
    member_token = _bearer(_token(member, doomed))
    visitor_token = _bearer(_token(bystander, doomed))
    bystander_token = _bearer(_token(bystander, other))
    for headers in (member_token, visitor_token, bystander_token):
        assert (await client.get(_TENANTS, headers=headers)).status_code == 200

    await _delete(client, doomed, superadmin_headers)

    assert (await client.get(_TENANTS, headers=member_token)).status_code == 401
    assert (await client.get(_TENANTS, headers=visitor_token)).status_code == 401
    assert (await client.get(_TENANTS, headers=bystander_token)).status_code == 200


async def test_deletion_succeeds_when_redis_is_down(
    client, db_session, superadmin_headers, monkeypatch
):
    import app.api.v1.endpoints.tenants as tenants

    async def redis_down(_tenant_id):
        raise RedisConnectionError("down")

    monkeypatch.setattr(tenants, "revoke_tenant_tokens", redis_down, raising=False)
    doomed = await _tenant(db_session)
    member, _ = await _user(db_session, doomed)
    await _delete(client, doomed, superadmin_headers)
    resp = await client.get(_TARGETS, headers=_bearer(_token(member, doomed)))
    assert resp.status_code == 401
