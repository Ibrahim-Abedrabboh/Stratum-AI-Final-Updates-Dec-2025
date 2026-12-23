"""Removing, deactivating or demoting a user takes their access away at once.

Security review of the switch-tenant fix: most routes trust the role in the
access token, so a deactivated or demoted admin kept their old authority until
the token expired and could even reactivate themselves (PATCH /users/{self}).

- Changing a user's role or active status, or removing them, revokes every
  access token issued to them (per-user cutoff, as GDPR anonymisation does).
- Admins cannot change their own role or active status.
- Tenant admins cannot demote, deactivate or remove a superadmin.
- get_current_user (app.tenancy.deps) refuses deleted or inactive users.
- A deactivated invitee cannot reactivate themself through the invite link.
"""

import hashlib
import secrets
import uuid

import pytest
from sqlalchemy import select

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_TARGETS = "/api/v1/pacing/targets"


async def _user(db, tenant_id, role, *, active=True, deleted=False, verified=True):
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    email = f"life-{uuid.uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        role=UserRole(role),
        is_active=active,
        is_verified=verified,
        is_deleted=deleted,
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user_id, tenant_id, role):
    from app.core.security import create_access_token

    token = create_access_token(
        subject=user_id, additional_claims={"tenant_id": tenant_id, "role": role}
    )
    return {"Authorization": f"Bearer {token}"}


async def test_admin_cannot_change_their_own_role_or_status(
    authenticated_client, test_user
):
    me = f"/api/v1/users/{test_user['id']}"

    role = await authenticated_client.patch(me, json={"role": "viewer"})
    status = await authenticated_client.patch(me, json={"is_active": False})
    name = await authenticated_client.patch(me, json={"full_name": "Renamed"})

    assert role.status_code == 403
    assert status.status_code == 403
    assert name.status_code == 200, name.text


@pytest.mark.parametrize("change", [{"is_active": False}, {"role": "viewer"}, "delete"])
async def test_lifecycle_changes_end_the_users_sessions(
    authenticated_client, client, db_session, test_tenant, change
):
    member = await _user(db_session, test_tenant["id"], "manager")
    member_id = member.id
    old_token = _headers(member_id, test_tenant["id"], "manager")
    before = await client.get(_TARGETS, headers=old_token)
    assert before.status_code == 200, before.text

    if change == "delete":
        resp = await authenticated_client.delete(f"/api/v1/users/{member_id}")
    else:
        resp = await authenticated_client.patch(
            f"/api/v1/users/{member_id}", json=change
        )
    assert resp.status_code == 200, resp.text

    after = await client.get(_TARGETS, headers=old_token)
    assert after.status_code == 401, after.text


async def test_deleted_users_token_is_refused_by_the_user_dependency(
    client, db_session, test_tenant
):
    # A token outliving its account (no revocation marker, e.g. Redis was
    # unavailable at removal): the database check still refuses it.
    gone = await _user(
        db_session, test_tenant["id"], "manager", deleted=True, active=False
    )
    headers = _headers(gone.id, test_tenant["id"], "manager")

    resp = await client.get(_TARGETS, headers=headers)

    assert resp.status_code == 401


async def test_tenant_admin_cannot_demote_or_remove_a_superadmin(
    authenticated_client, db_session, test_tenant
):
    boss = await _user(db_session, test_tenant["id"], "superadmin")
    url = f"/api/v1/users/{boss.id}"

    demote = await authenticated_client.patch(url, json={"role": "viewer"})
    disable = await authenticated_client.patch(url, json={"is_active": False})
    remove = await authenticated_client.delete(url)

    assert demote.status_code == 403
    assert disable.status_code == 403
    assert remove.status_code == 403


async def test_deactivated_invitee_cannot_accept_the_invite(
    client, db_session, test_tenant
):
    from app.api.v1.endpoints.auth import INVITE_TOKEN_PREFIX, get_redis_client
    from app.base_models import User

    invitee = await _user(
        db_session, test_tenant["id"], "admin", active=False, verified=False
    )
    invitee_id = invitee.id
    token = secrets.token_urlsafe(32)
    redis = await get_redis_client()
    await redis.setex(
        f"{INVITE_TOKEN_PREFIX}{hashlib.sha256(token.encode()).hexdigest()}",
        600,
        str(invitee_id),
    )
    await redis.close()

    resp = await client.post(
        "/api/v1/auth/accept-invite",
        json={
            "token": token,
            "full_name": "Wrong Person",
            "password": "Chosenpassword123",
        },
    )

    assert resp.status_code in (400, 403, 404), resp.text
    db_session.expire_all()
    row = (
        await db_session.execute(select(User).where(User.id == invitee_id))
    ).scalar_one()
    assert row.is_active is False


# ---------------------------------------------------------------------------
# Re-review follow-ups
# ---------------------------------------------------------------------------


async def test_removal_succeeds_when_redis_is_down(
    authenticated_client, db_session, test_tenant, monkeypatch
):
    # redis.exceptions errors are not the Python builtins; a Redis outage
    # must not turn a committed removal into a 500.
    import redis.exceptions

    from app.api.v1.endpoints import users as users_module

    async def redis_down(_user_id):
        raise redis.exceptions.ConnectionError("redis down (test)")

    monkeypatch.setattr(users_module, "revoke_user_tokens", redis_down)
    member = await _user(db_session, test_tenant["id"], "analyst")

    resp = await authenticated_client.delete(f"/api/v1/users/{member.id}")

    assert resp.status_code == 200, resp.text


async def test_repeating_a_role_change_still_ends_sessions(
    authenticated_client, db_session, test_tenant, monkeypatch
):
    # A retry after a failed revocation finds the role already changed; it
    # must still revoke, so retrying repairs the failure.
    from app.api.v1.endpoints import users as users_module

    revoked: list[int] = []

    async def spy(user_id):
        revoked.append(user_id)

    monkeypatch.setattr(users_module, "revoke_user_tokens", spy)
    member = await _user(db_session, test_tenant["id"], "viewer")

    resp = await authenticated_client.patch(
        f"/api/v1/users/{member.id}", json={"role": "viewer"}
    )

    assert resp.status_code == 200, resp.text
    assert revoked == [member.id]


@pytest.mark.parametrize("state", ["deleted", "demoted"])
async def test_stale_admin_token_cannot_manage_users(
    client, db_session, test_tenant, state
):
    # The account was removed or demoted but its old admin token was not
    # revoked (e.g. Redis was down). User management checks the caller's
    # current account, not the token's role.
    if state == "deleted":
        caller = await _user(
            db_session, test_tenant["id"], "admin", deleted=True, active=False
        )
    else:
        caller = await _user(db_session, test_tenant["id"], "viewer")
    victim = await _user(db_session, test_tenant["id"], "admin")
    headers = _headers(caller.id, test_tenant["id"], "admin")

    invite = await client.post(
        "/api/v1/users/invite",
        json={"email": f"new-{uuid.uuid4().hex[:6]}@example.com", "role": "admin"},
        headers=headers,
    )
    demote = await client.patch(
        f"/api/v1/users/{victim.id}", json={"role": "viewer"}, headers=headers
    )
    remove = await client.delete(f"/api/v1/users/{victim.id}", headers=headers)

    for resp in (invite, demote, remove):
        assert resp.status_code in (401, 403), resp.text


async def test_tenant_admin_cannot_anonymise_a_superadmin(
    authenticated_client, db_session, test_tenant
):
    from sqlalchemy import update

    from app.base_models import Tenant

    # GDPR tools are an enterprise feature; without this the tier gate
    # answers 403 before the role check is reached.
    await db_session.execute(
        update(Tenant).where(Tenant.id == test_tenant["id"]).values(plan="enterprise")
    )
    boss = await _user(db_session, test_tenant["id"], "superadmin")

    resp = await authenticated_client.post(
        "/api/v1/gdpr/anonymize",
        json={"user_id": boss.id, "confirmation": "CONFIRM_DELETE"},
    )

    assert resp.status_code == 403, resp.text
    assert "superadmin" in resp.text.lower()


async def test_reinviting_a_deactivated_invitee_is_refused(
    authenticated_client, db_session, test_tenant
):
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    email = f"pending-{uuid.uuid4().hex[:6]}@example.com"
    db_session.add(
        User(
            tenant_id=test_tenant["id"],
            email=encrypt_pii(email),
            email_hash=hash_pii_for_lookup(email),
            password_hash=get_password_hash("integration-pass-123"),
            role=UserRole.ANALYST,
            is_active=False,
            is_verified=False,
        )
    )
    await db_session.flush()

    resp = await authenticated_client.post(
        "/api/v1/users/invite", json={"email": email, "role": "analyst"}
    )

    # Re-inviting would send a link accept-invite now refuses.
    assert resp.status_code == 409, resp.text


async def _enterprise(db_session, tenant_id):
    from sqlalchemy import update

    from app.base_models import Tenant

    # GDPR tools are an enterprise feature (tier gate answers 403 first).
    await db_session.execute(
        update(Tenant).where(Tenant.id == tenant_id).values(plan="enterprise")
    )


async def test_removed_admin_cannot_export_users_data(client, db_session, test_tenant):
    await _enterprise(db_session, test_tenant["id"])
    gone = await _user(
        db_session, test_tenant["id"], "admin", deleted=True, active=False
    )
    member = await _user(db_session, test_tenant["id"], "analyst")
    headers = _headers(gone.id, test_tenant["id"], "admin")

    resp = await client.post(
        "/api/v1/gdpr/export", json={"user_id": member.id}, headers=headers
    )

    assert resp.status_code in (401, 403), resp.text
    assert "profile" not in resp.text


async def test_tenant_admin_cannot_export_a_superadmin(
    authenticated_client, db_session, test_tenant
):
    await _enterprise(db_session, test_tenant["id"])
    boss = await _user(db_session, test_tenant["id"], "superadmin")

    resp = await authenticated_client.post(
        "/api/v1/gdpr/export", json={"user_id": boss.id}
    )

    assert resp.status_code == 403, resp.text
    assert "superadmin" in resp.text.lower()
