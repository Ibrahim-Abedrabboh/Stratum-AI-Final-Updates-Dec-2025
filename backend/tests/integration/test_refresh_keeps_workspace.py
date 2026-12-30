# =============================================================================
# Stratum AI - Token refresh keeps the workspace the user switched to
# =============================================================================
"""/auth/refresh always issued the new access token for the user's home
workspace and home role. About 30 minutes after a workspace switch the next
background refresh silently moved the user back home, while the app still
showed the workspace they had switched to.

Refresh now follows the refresh token's tenant_id claim: for another
workspace it re-checks the membership (active, workspace not deleted) the way
/auth/switch-tenant does and keeps that workspace and its membership role.
If the membership no longer holds, the refresh is refused (sign in again)
rather than quietly moving the user somewhere else.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

import uuid

import jwt
import pytest
from sqlalchemy import update

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_REFRESH = "/api/v1/auth/refresh"
_SWITCH = "/api/v1/auth/switch-tenant"


async def _tenant(db, label):
    from app.base_models import Tenant

    tenant = Tenant(
        name=label, slug=f"{label}-{uuid.uuid4().hex[:6]}", plan="professional"
    )
    db.add(tenant)
    await db.flush()
    return tenant


async def _setup(db):
    from app.base_models import User, UserRole, UserTenantMembership
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    home = await _tenant(db, "home")
    other = await _tenant(db, "other")
    email = f"keepws-{uuid.uuid4().hex[:8]}@example.com"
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
    await db.flush()
    membership = UserTenantMembership(
        user_id=user.id, tenant_id=other.id, role=UserRole.ANALYST, is_active=True
    )
    db.add(membership)
    await db.flush()
    return user, home, other, membership


def _claims(token):
    return jwt.decode(token, options={"verify_signature": False})


async def _switch(client, user, home, other):
    from app.core.security import create_access_token, create_refresh_token

    access = create_access_token(
        subject=user.id, additional_claims={"tenant_id": home.id, "role": "admin"}
    )
    resp = await client.post(
        _SWITCH,
        json={
            "tenant_id": other.id,
            "refresh_token": create_refresh_token(subject=user.id, tenant_id=home.id),
        },
        headers={"Authorization": f"Bearer {access}"},
    )
    assert resp.status_code == 200, resp.text
    return resp.json()["data"]["refresh_token"]


async def test_refresh_after_a_switch_stays_in_the_switched_workspace(
    client, db_session
):
    user, home, other, _ = await _setup(db_session)
    refresh = await _switch(client, user, home, other)

    resp = await client.post(_REFRESH, json={"refresh_token": refresh})
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    access = _claims(data["access_token"])
    assert access["tenant_id"] == other.id
    assert access["role"] == "analyst"
    assert _claims(data["refresh_token"])["tenant_id"] == other.id


async def test_refresh_is_refused_once_the_membership_is_removed(client, db_session):
    from app.base_models import UserTenantMembership

    user, home, other, membership = await _setup(db_session)
    refresh = await _switch(client, user, home, other)
    await db_session.execute(
        update(UserTenantMembership)
        .where(UserTenantMembership.id == membership.id)
        .values(is_active=False)
    )
    await db_session.flush()

    resp = await client.post(_REFRESH, json={"refresh_token": refresh})
    assert resp.status_code == 401, resp.text
    assert "access_token" not in resp.text


async def test_refresh_is_refused_once_the_switched_workspace_is_deleted(
    client, db_session
):
    from app.base_models import Tenant

    user, home, other, _ = await _setup(db_session)
    refresh = await _switch(client, user, home, other)
    await db_session.execute(
        update(Tenant).where(Tenant.id == other.id).values(is_deleted=True)
    )
    await db_session.flush()

    resp = await client.post(_REFRESH, json={"refresh_token": refresh})
    assert resp.status_code == 401, resp.text


async def test_refresh_in_the_home_workspace_is_unchanged(client, db_session):
    from app.core.security import create_refresh_token

    user, home, _, _ = await _setup(db_session)
    resp = await client.post(
        _REFRESH,
        json={
            "refresh_token": create_refresh_token(subject=user.id, tenant_id=home.id)
        },
    )
    assert resp.status_code == 200, resp.text
    access = _claims(resp.json()["data"]["access_token"])
    assert (access["tenant_id"], access["role"]) == (home.id, "admin")


async def test_a_refresh_token_without_a_workspace_refreshes_at_home(
    client, db_session
):
    """Refresh tokens issued before the tenant_id claim existed."""
    from app.core.security import create_refresh_token

    user, home, _, _ = await _setup(db_session)
    resp = await client.post(
        _REFRESH, json={"refresh_token": create_refresh_token(subject=user.id)}
    )
    assert resp.status_code == 200, resp.text
    assert _claims(resp.json()["data"]["access_token"])["tenant_id"] == home.id
