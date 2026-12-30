# =============================================================================
# Stratum AI - Session hardening from the security reviews (#14, #15, #17, #19)
# =============================================================================
"""
- #14 Refresh rotation was check-then-write: two refreshes racing with one
  token could both pass the blacklist check and fork two live sessions. The
  token is now claimed atomically, so exactly one wins.
- #15 A redis-py error in the revocation check escaped as a 500 instead of the
  503 every caller maps a Redis outage to. It still refused the request.
- #17 After a workspace switch the previous workspace's access token kept
  working for up to 30 minutes. The switch now ends it.
- #19 /auth/revoke audited a logout under the user's home workspace, because
  refresh tokens did not say which workspace they were issued for. They now
  carry it.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

import asyncio
import uuid

import jwt
import pytest
import redis.exceptions
from sqlalchemy import select

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_REFRESH = "/api/v1/auth/refresh"
_SWITCH = "/api/v1/auth/switch-tenant"
_REVOKE = "/api/v1/auth/revoke"
_TENANTS = "/api/v1/auth/tenants"


async def _tenant(db, label):
    from app.base_models import Tenant

    tenant = Tenant(
        name=label, slug=f"{label}-{uuid.uuid4().hex[:6]}", plan="professional"
    )
    db.add(tenant)
    await db.flush()
    return tenant


async def _user(db, tenant_id, role="admin"):
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    email = f"hardening-{uuid.uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        role=UserRole(role),
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    await db.flush()
    return user


async def _two_workspaces(db):
    from app.base_models import UserRole, UserTenantMembership

    home = await _tenant(db, "home")
    other = await _tenant(db, "other")
    user = await _user(db, home.id)
    db.add(
        UserTenantMembership(
            user_id=user.id,
            tenant_id=other.id,
            role=UserRole.ANALYST,
            is_active=True,
        )
    )
    await db.flush()
    return user, home, other


def _access(user_id, tenant_id, role="admin"):
    from app.core.security import create_access_token

    return create_access_token(
        subject=user_id, additional_claims={"tenant_id": tenant_id, "role": role}
    )


def _refresh(user_id, tenant_id):
    """The session's refresh token, which a workspace switch requires."""
    from app.core.security import create_refresh_token

    return create_refresh_token(subject=user_id, tenant_id=tenant_id)


def _claims(token):
    return jwt.decode(token, options={"verify_signature": False})


# ---------------------------------------------------------------------------
# #14 Atomic refresh rotation
# ---------------------------------------------------------------------------


async def test_racing_refreshes_with_one_token_give_exactly_one_session(
    client, db_session
):
    from app.core.security import create_refresh_token

    user, home, _ = await _two_workspaces(db_session)
    token = create_refresh_token(subject=user.id, tenant_id=home.id)

    results = await asyncio.gather(
        *(client.post(_REFRESH, json={"refresh_token": token}) for _ in range(5))
    )
    statuses = sorted(r.status_code for r in results)
    assert statuses.count(200) == 1, statuses
    assert all(s == 401 for s in statuses if s != 200), statuses


async def test_claiming_a_token_works_once(db_session):
    from app.core.security import claim_token_once, create_refresh_token, decode_token

    token = create_refresh_token(subject=1)
    payload = decode_token(token)
    assert await claim_token_once(token, payload) is True
    assert await claim_token_once(token, payload) is False


# ---------------------------------------------------------------------------
# #15 redis-py errors give 503, not 500
# ---------------------------------------------------------------------------


class _BrokenRedis:
    async def exists(self, *_a, **_kw):
        raise redis.exceptions.ConnectionError("redis down")

    async def get(self, *_a, **_kw):
        raise redis.exceptions.ConnectionError("redis down")


async def test_revocation_check_reports_a_redis_py_error_as_unavailable(monkeypatch):
    from app.core import security

    async def broken_pool():
        return _BrokenRedis()

    monkeypatch.setattr(security, "get_redis_pool", broken_pool)
    with pytest.raises(ConnectionError):
        await security.is_token_blacklisted({"sub": "1", "iat": 1, "jti": "x"}, "t")


async def test_middleware_answers_503_when_redis_py_fails(
    client, db_session, monkeypatch
):
    from app.core import security

    user, home, _ = await _two_workspaces(db_session)

    async def broken_pool():
        return _BrokenRedis()

    monkeypatch.setattr(security, "get_redis_pool", broken_pool)
    resp = await client.get(
        _TENANTS, headers={"Authorization": f"Bearer {_access(user.id, home.id)}"}
    )
    assert resp.status_code == 503, resp.text


# ---------------------------------------------------------------------------
# #17 A switch ends the previous workspace's access token
# ---------------------------------------------------------------------------


async def test_switch_ends_the_access_token_it_was_made_with(client, db_session):
    user, home, other = await _two_workspaces(db_session)
    old_access = _access(user.id, home.id)
    headers = {"Authorization": f"Bearer {old_access}"}

    resp = await client.post(
        _SWITCH,
        json={"tenant_id": other.id, "refresh_token": _refresh(user.id, home.id)},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text

    reuse = await client.get(_TENANTS, headers=headers)
    assert reuse.status_code == 401, reuse.text

    new_access = resp.json()["data"]["access_token"]
    ok = await client.get(_TENANTS, headers={"Authorization": f"Bearer {new_access}"})
    assert ok.status_code == 200, ok.text


async def test_switch_refuses_when_the_old_access_token_cannot_be_ended(
    client, db_session, monkeypatch
):
    user, home, other = await _two_workspaces(db_session)
    headers = {"Authorization": f"Bearer {_access(user.id, home.id)}"}

    async def unavailable(_token, _payload):
        raise redis.exceptions.ConnectionError("redis down")

    # The switch claims tokens atomically (claim_token_once) rather than
    # plain-blacklisting them; Redis failing there must still refuse it.
    monkeypatch.setattr("app.api.v1.endpoints.auth.claim_token_once", unavailable)
    resp = await client.post(
        _SWITCH,
        json={"tenant_id": other.id, "refresh_token": _refresh(user.id, home.id)},
        headers=headers,
    )
    assert resp.status_code == 503, resp.text
    assert "access_token" not in resp.text


# ---------------------------------------------------------------------------
# #19 Refresh tokens carry their workspace; revoke audits in it
# ---------------------------------------------------------------------------


async def test_switch_issues_a_refresh_token_for_the_new_workspace(client, db_session):
    user, home, other = await _two_workspaces(db_session)
    resp = await client.post(
        _SWITCH,
        json={"tenant_id": other.id, "refresh_token": _refresh(user.id, home.id)},
        headers={"Authorization": f"Bearer {_access(user.id, home.id)}"},
    )
    assert resp.status_code == 200, resp.text
    assert _claims(resp.json()["data"]["refresh_token"])["tenant_id"] == other.id


async def test_refresh_keeps_the_workspace_claim_of_the_access_token(
    client, db_session
):
    from app.core.security import create_refresh_token

    user, home, _ = await _two_workspaces(db_session)
    token = create_refresh_token(subject=user.id, tenant_id=home.id)
    resp = await client.post(_REFRESH, json={"refresh_token": token})
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert (
        _claims(data["refresh_token"])["tenant_id"]
        == _claims(data["access_token"])["tenant_id"]
    )


async def test_revoke_audits_in_the_workspace_the_token_was_issued_for(
    client, db_session
):
    from app.base_models import AuditAction, AuditLog
    from app.core.security import create_refresh_token

    user, _home, other = await _two_workspaces(db_session)
    token = create_refresh_token(subject=user.id, tenant_id=other.id)
    resp = await client.post(_REVOKE, json={"refresh_token": token})
    assert resp.status_code == 200, resp.text

    rows = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.user_id == user.id,
                    AuditLog.action == AuditAction.LOGOUT,
                )
            )
        )
        .scalars()
        .all()
    )
    assert [r.tenant_id for r in rows] == [other.id]


async def test_revoke_without_a_workspace_claim_audits_in_the_home_workspace(
    client, db_session
):
    """Refresh tokens issued before this change have no tenant_id claim."""
    from app.base_models import AuditAction, AuditLog
    from app.core.security import create_refresh_token

    user, home, _ = await _two_workspaces(db_session)
    token = create_refresh_token(subject=user.id)
    resp = await client.post(_REVOKE, json={"refresh_token": token})
    assert resp.status_code == 200, resp.text
    rows = (
        (
            await db_session.execute(
                select(AuditLog).where(
                    AuditLog.user_id == user.id,
                    AuditLog.action == AuditAction.LOGOUT,
                )
            )
        )
        .scalars()
        .all()
    )
    assert [r.tenant_id for r in rows] == [home.id]


# ---------------------------------------------------------------------------
# Review follow-ups: switch is atomic too; redis-py errors elsewhere
# ---------------------------------------------------------------------------


async def test_racing_switches_with_one_session_give_exactly_one(client, db_session):
    """Parallel switches with the same tokens must not fork the session."""
    from app.core.security import create_refresh_token

    user, home, other = await _two_workspaces(db_session)
    headers = {"Authorization": f"Bearer {_access(user.id, home.id)}"}
    refresh = create_refresh_token(subject=user.id, tenant_id=home.id)

    results = await asyncio.gather(
        *(
            client.post(
                _SWITCH,
                json={"tenant_id": other.id, "refresh_token": refresh},
                headers=headers,
            )
            for _ in range(5)
        )
    )
    statuses = sorted(r.status_code for r in results)
    assert statuses.count(200) == 1, statuses
    # Losers are refused. Usually 401 (the claim failed); in this harness all
    # requests share one database session, so under RLS a concurrent request
    # can move the session's tenant scope and a loser fails its membership
    # read with 403 first. Production gives each request its own session.
    assert all(s in (401, 403) for s in statuses if s != 200), statuses


async def test_switch_racing_a_refresh_lets_only_one_use_the_token(client, db_session):
    from app.core.security import create_refresh_token

    user, home, other = await _two_workspaces(db_session)
    refresh = create_refresh_token(subject=user.id, tenant_id=home.id)
    switch, refreshed = await asyncio.gather(
        client.post(
            _SWITCH,
            json={"tenant_id": other.id, "refresh_token": refresh},
            headers={"Authorization": f"Bearer {_access(user.id, home.id)}"},
        ),
        client.post(_REFRESH, json={"refresh_token": refresh}),
    )
    statuses = sorted([switch.status_code, refreshed.status_code])
    # One wins; the other is refused (401 from the failed claim, or 403 when the
    # shared test session's RLS scope makes the switch's membership read fail
    # first; see test_racing_switches_with_one_session_give_exactly_one).
    assert statuses[0] == 200 and statuses[1] in (401, 403), (
        switch.text,
        refreshed.text,
    )


async def test_login_still_works_when_the_rate_limiter_hits_a_redis_py_error(
    client, db_session, monkeypatch
):
    """The handler means to allow login during a Redis outage, not 500."""
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    email = f"login-redis-{uuid.uuid4().hex[:8]}@example.com"
    home = await _tenant(db_session, "login")
    db_session.add(
        User(
            tenant_id=home.id,
            email=encrypt_pii(email),
            email_hash=hash_pii_for_lookup(email),
            password_hash=get_password_hash("integration-pass-123"),
            role=UserRole.ADMIN,
            is_active=True,
            is_verified=True,
        )
    )
    await db_session.flush()

    async def down(*_a, **_kw):
        raise redis.exceptions.ConnectionError("redis down")

    for name in (
        "check_login_rate_limit",
        "clear_login_attempts",
        "record_failed_login",
    ):
        monkeypatch.setattr(f"app.api.v1.endpoints.auth.{name}", down)
    resp = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "integration-pass-123"},
    )
    assert resp.status_code == 200, resp.text


async def test_logout_degrades_instead_of_500_on_a_redis_py_error(
    client, db_session, monkeypatch
):
    user, home, _ = await _two_workspaces(db_session)

    async def down(*_a, **_kw):
        raise redis.exceptions.ConnectionError("redis down")

    monkeypatch.setattr("app.api.v1.endpoints.auth.blacklist_token", down)
    resp = await client.post(
        "/api/v1/auth/logout",
        headers={"Authorization": f"Bearer {_access(user.id, home.id)}"},
    )
    assert resp.status_code == 200, resp.text
