"""/auth/refresh keeps the session in the workspace it was switched to.

It used to issue tokens for the user's home workspace and home role whatever
the session was in. About 30 minutes after a switch the next background
refresh moved the user back, while the UI still showed the other workspace.
"""

import uuid

import jwt
import pytest
import pytest_asyncio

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


@pytest_asyncio.fixture
async def session(db_session):
    """An admin at home who is an analyst in another workspace."""
    from app.base_models import User, UserRole, UserTenantMembership
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    home = await _tenant(db_session, "home")
    other = await _tenant(db_session, "other")
    email = f"refresh-{uuid.uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=home.id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        role=UserRole.ADMIN,
        is_active=True,
        is_verified=True,
    )
    db_session.add(user)
    await db_session.flush()
    membership = UserTenantMembership(
        user_id=user.id, tenant_id=other.id, role=UserRole.ANALYST, is_active=True
    )
    db_session.add(membership)
    await db_session.flush()
    return user, home, other, membership


def _refresh_token(user, tenant_id=None):
    from app.core.security import create_refresh_token

    return create_refresh_token(subject=user.id, tenant_id=tenant_id)


def _claims(token):
    return jwt.decode(token, options={"verify_signature": False})


async def _refresh(client, token):
    return await client.post(_REFRESH, json={"refresh_token": token})


async def test_refresh_after_a_switch_stays_in_that_workspace(client, session):
    from app.core.security import create_access_token

    user, home, other, _ = session
    access = create_access_token(
        subject=user.id, additional_claims={"tenant_id": home.id, "role": "admin"}
    )
    switched = await client.post(
        _SWITCH,
        json={"tenant_id": other.id, "refresh_token": _refresh_token(user, home.id)},
        headers={"Authorization": f"Bearer {access}"},
    )
    assert switched.status_code == 200, switched.text
    token = switched.json()["data"]["refresh_token"]

    # Twice: the rotated token has to carry the workspace on as well.
    for _ in range(2):
        resp = await _refresh(client, token)
        assert resp.status_code == 200, resp.text
        data = resp.json()["data"]
        claims = _claims(data["access_token"])
        assert (claims["tenant_id"], claims["role"]) == (other.id, "analyst")
        token = data["refresh_token"]


async def test_refresh_uses_the_current_membership_role(client, db_session, session):
    from app.base_models import UserRole

    user, _, other, membership = session
    membership.role = UserRole.VIEWER
    await db_session.flush()

    resp = await _refresh(client, _refresh_token(user, other.id))
    assert _claims(resp.json()["data"]["access_token"])["role"] == "viewer"


@pytest.mark.parametrize("lost", ["membership", "workspace"])
async def test_refresh_ends_the_session_when_access_is_gone(
    client, db_session, session, lost
):
    """Not a quiet move home: the UI would still show the other workspace."""
    user, _, other, membership = session
    token = _refresh_token(user, other.id)
    if lost == "membership":
        membership.is_active = False
    else:
        other.is_deleted = True
    await db_session.flush()

    resp = await _refresh(client, token)
    assert resp.status_code == 401, resp.text
    assert "access_token" not in resp.text

    # The token is spent, so getting access back does not revive the session.
    membership.is_active = True
    other.is_deleted = False
    await db_session.flush()
    assert (await _refresh(client, token)).status_code == 401


@pytest.mark.parametrize("with_claim", [True, False])
async def test_home_sessions_and_older_tokens_get_the_home_workspace(
    client, session, with_claim
):
    user, home, _, _ = session
    resp = await _refresh(client, _refresh_token(user, home.id if with_claim else None))
    assert resp.status_code == 200, resp.text
    claims = _claims(resp.json()["data"]["access_token"])
    assert (claims["tenant_id"], claims["role"]) == (home.id, "admin")
