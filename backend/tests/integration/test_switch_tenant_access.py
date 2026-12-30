"""/auth/switch-tenant must not hand out access the account no longer has.

1. A removed (soft-deleted) or deactivated user still holding a live access
   token could call switch-tenant and receive fresh tokens, again and again.
2. Role changes updated ``users.role`` only, while switch-tenant issued the
   role stored on the membership row, so a demoted admin could switch into
   their own tenant and get an admin token back.

Switching into the user's home tenant now issues ``users.role`` (what login
issues); other tenants keep their membership role. Role changes, deactivation
and removal also update the home-tenant membership.
"""

import uuid

import jwt
import pytest
from sqlalchemy import select

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_SWITCH = "/api/v1/auth/switch-tenant"


async def _tenant(db, label):
    from app.base_models import Tenant

    tenant = Tenant(
        name=label, slug=f"{label}-{uuid.uuid4().hex[:6]}", plan="professional"
    )
    db.add(tenant)
    await db.flush()
    return tenant


async def _user(db, tenant_id, role, *, active=True, deleted=False):
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    email = f"switch-{uuid.uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        role=UserRole(role),
        is_active=active,
        is_verified=True,
        is_deleted=deleted,
    )
    db.add(user)
    await db.flush()
    return user


async def _membership(db, user, tenant_id, role, *, default=False):
    from app.base_models import UserRole, UserTenantMembership

    membership = UserTenantMembership(
        user_id=user.id,
        tenant_id=tenant_id,
        role=UserRole(role),
        is_default=default,
        is_active=True,
    )
    db.add(membership)
    await db.flush()
    return membership


def _headers(user_id, tenant_id, role):
    from app.core.security import create_access_token

    token = create_access_token(
        subject=user_id, additional_claims={"tenant_id": tenant_id, "role": role}
    )
    return {"Authorization": f"Bearer {token}"}


def _refresh(user_id):
    """The session's refresh token, which a workspace switch requires."""
    from app.core.security import create_refresh_token

    return create_refresh_token(subject=user_id)


def _role_in(token: str) -> str:
    return jwt.decode(token, options={"verify_signature": False})["role"]


@pytest.mark.parametrize(
    "state", [{"deleted": True, "active": False}, {"deleted": False, "active": False}]
)
async def test_removed_or_deactivated_user_cannot_switch(client, db_session, state):
    home = await _tenant(db_session, "home")
    other = await _tenant(db_session, "other")
    user = await _user(db_session, home.id, "admin", **state)
    await _membership(db_session, user, home.id, "admin", default=True)
    await _membership(db_session, user, other.id, "admin")
    # A token issued before the account was removed or deactivated.
    headers = _headers(user.id, home.id, "admin")

    for target in (home.id, other.id):
        resp = await client.post(_SWITCH, json={"tenant_id": target}, headers=headers)
        # 403 from the account check; under RLS a deleted user's row is not
        # even visible and the switch stops earlier with 401. Either way no
        # token is issued.
        assert resp.status_code in (401, 403), resp.text
        assert "access_token" not in resp.text


async def test_demoted_user_gets_their_current_role_in_the_home_tenant(
    client, db_session
):
    home = await _tenant(db_session, "home")
    user = await _user(db_session, home.id, "viewer")
    # Membership still says admin (written before the demotion).
    await _membership(db_session, user, home.id, "admin", default=True)
    headers = _headers(user.id, home.id, "viewer")

    resp = await client.post(
        _SWITCH,
        json={"tenant_id": home.id, "refresh_token": _refresh(user.id)},
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    assert data["role"] == "viewer"
    assert _role_in(data["access_token"]) == "viewer"


async def test_other_tenant_keeps_its_membership_role(client, db_session):
    home = await _tenant(db_session, "home")
    other = await _tenant(db_session, "other")
    user = await _user(db_session, home.id, "viewer")
    await _membership(db_session, user, home.id, "viewer", default=True)
    await _membership(db_session, user, other.id, "manager")
    headers = _headers(user.id, home.id, "viewer")

    resp = await client.post(
        _SWITCH,
        json={"tenant_id": other.id, "refresh_token": _refresh(user.id)},
        headers=headers,
    )

    assert resp.status_code == 200, resp.text
    assert _role_in(resp.json()["data"]["access_token"]) == "manager"


async def _home_membership(db, user_id, tenant_id):
    from app.base_models import UserTenantMembership

    db.expire_all()
    return (
        await db.execute(
            select(UserTenantMembership).where(
                UserTenantMembership.user_id == user_id,
                UserTenantMembership.tenant_id == tenant_id,
            )
        )
    ).scalar_one()


async def test_role_change_updates_the_home_membership(
    authenticated_client, db_session, test_tenant
):
    member = await _user(db_session, test_tenant["id"], "admin")
    await _membership(db_session, member, test_tenant["id"], "admin", default=True)

    resp = await authenticated_client.patch(
        f"/api/v1/users/{member.id}", json={"role": "viewer"}
    )

    assert resp.status_code == 200, resp.text
    membership = await _home_membership(db_session, member.id, test_tenant["id"])
    assert getattr(membership.role, "value", membership.role) == "viewer"


async def test_deactivating_and_removing_update_the_home_membership(
    authenticated_client, db_session, test_tenant
):
    member = await _user(db_session, test_tenant["id"], "analyst")
    await _membership(db_session, member, test_tenant["id"], "analyst", default=True)
    member_id = member.id  # the helper below expires loaded objects

    off = await authenticated_client.patch(
        f"/api/v1/users/{member_id}", json={"is_active": False}
    )
    assert off.status_code == 200, off.text
    assert (
        await _home_membership(db_session, member_id, test_tenant["id"])
    ).is_active is False

    on = await authenticated_client.patch(
        f"/api/v1/users/{member_id}", json={"is_active": True}
    )
    assert on.status_code == 200, on.text
    assert (
        await _home_membership(db_session, member_id, test_tenant["id"])
    ).is_active is True

    removed = await authenticated_client.delete(f"/api/v1/users/{member_id}")
    assert removed.status_code == 200, removed.text
    assert (
        await _home_membership(db_session, member_id, test_tenant["id"])
    ).is_active is False


async def _second_workspace(db_session):
    """A user with a home tenant and an active membership in a second one."""
    home = await _tenant(db_session, "home")
    other = await _tenant(db_session, "other")
    user = await _user(db_session, home.id, "admin")
    await _membership(db_session, user, other.id, "analyst")
    return user, home, other


async def test_switch_ends_the_refresh_token_it_replaces(client, db_session):
    """The old refresh token must not outlive the switch (up to 7 days)."""
    from app.core.security import create_refresh_token

    user, home, other = await _second_workspace(db_session)
    old_refresh = create_refresh_token(subject=user.id)
    resp = await client.post(
        _SWITCH,
        json={"tenant_id": other.id, "refresh_token": old_refresh},
        headers=_headers(user.id, home.id, "admin"),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["data"]["refresh_token"] != old_refresh

    reuse = await client.post(
        "/api/v1/auth/refresh", json={"refresh_token": old_refresh}
    )
    assert reuse.status_code == 401, reuse.text
    assert "revoked" in reuse.json()["detail"].lower()


async def test_switch_refuses_another_users_refresh_token_and_leaves_it_alone(
    client, db_session
):
    """A switch requires the switching user's own refresh token."""
    from app.core.security import (
        create_refresh_token,
        decode_token,
        is_token_blacklisted,
    )

    user, home, other = await _second_workspace(db_session)
    stranger = await _user(db_session, home.id, "viewer")
    theirs = create_refresh_token(subject=stranger.id)
    resp = await client.post(
        _SWITCH,
        json={"tenant_id": other.id, "refresh_token": theirs},
        headers=_headers(user.id, home.id, "admin"),
    )
    assert resp.status_code == 401, resp.text
    assert not await is_token_blacklisted(decode_token(theirs), theirs)


async def test_switch_refuses_when_the_old_token_cannot_be_ended(
    client, db_session, monkeypatch
):
    """No new tokens while the old one would stay live (Redis down)."""
    import redis.exceptions

    from app.core.security import create_refresh_token

    async def unavailable(_token, _payload):
        raise redis.exceptions.ConnectionError("redis down")

    # The switch claims tokens atomically (claim_token_once) rather than
    # plain-blacklisting them; Redis failing there must still refuse it.
    monkeypatch.setattr("app.api.v1.endpoints.auth.claim_token_once", unavailable)
    user, home, other = await _second_workspace(db_session)
    resp = await client.post(
        _SWITCH,
        json={
            "tenant_id": other.id,
            "refresh_token": create_refresh_token(subject=user.id),
        },
        headers=_headers(user.id, home.id, "admin"),
    )
    assert resp.status_code == 503, resp.text
    assert "access_token" not in resp.text


async def test_switch_without_a_refresh_token_is_refused(client, db_session):
    """The access token alone no longer buys a fresh 7-day refresh token."""
    user, home, other = await _second_workspace(db_session)
    resp = await client.post(
        _SWITCH,
        json={"tenant_id": other.id},
        headers=_headers(user.id, home.id, "admin"),
    )
    assert resp.status_code == 401, resp.text
