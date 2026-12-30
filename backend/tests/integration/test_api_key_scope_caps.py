# =============================================================================
# Stratum AI - API key scopes follow the owner's role; superadmins manage keys
# =============================================================================
"""Two gaps from the review of #830.

1. A key's scopes were fixed when it was made. A superadmin's ``admin`` key
   kept ``admin`` after its owner was demoted to a viewer who stayed in the
   tenant. Scopes now count only while the owner's current role in the key's
   tenant allows them: admin needs admin or superadmin, write needs manager
   or above, read any active role.
2. Only a key's creator could list, deactivate or delete it, so no other
   superadmin could stop a disabled user's keys (which came back on
   reactivation). Superadmins now manage every key in the tenant they act in.
   Regenerating stays creator-only: it hands back a new plaintext key that
   would then act as someone else.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import update

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_WHOAMI = "/api/v1/programmatic/whoami"
_KEYS = "/api/v1/api-keys"
_ALL = ["read", "write", "admin"]


async def _seed_key(db_session, tenant_id: int, user_id: int, scopes=None) -> tuple:
    from app.core.security import hash_api_key
    from app.models import APIKey

    plaintext = f"stratum-scope-test-{uuid.uuid4().hex}"
    key = APIKey(
        tenant_id=tenant_id,
        user_id=user_id,
        name="scope-test-key",
        key_hash=hash_api_key(plaintext),
        key_prefix=plaintext[:8],
        scopes=scopes or list(_ALL),
        is_active=True,
    )
    db_session.add(key)
    await db_session.flush()
    return key.id, plaintext


async def _set_role(db_session, user_id: int, role) -> None:
    from app.models import User

    await db_session.execute(update(User).where(User.id == user_id).values(role=role))
    await db_session.flush()


async def _scopes(client: AsyncClient, plaintext: str) -> list:
    resp = await client.get(_WHOAMI, headers={"X-API-Key": plaintext})
    assert resp.status_code == 200, resp.text
    return sorted(resp.json()["data"]["scopes"])


@pytest.mark.parametrize(
    "role, expected",
    [
        ("admin", ["admin", "read", "write"]),
        ("manager", ["read", "write"]),
        ("analyst", ["read"]),
        ("viewer", ["read"]),
    ],
)
async def test_scopes_are_capped_by_the_owners_home_role(
    client, db_session, test_tenant, test_user, role, expected
):
    from app.models import UserRole

    _, plaintext = await _seed_key(db_session, test_tenant["id"], test_user["id"])
    await _set_role(db_session, test_user["id"], UserRole(role))
    assert await _scopes(client, plaintext) == expected


async def test_superadmin_owner_keeps_every_scope_in_another_tenant(
    client, db_session, test_tenant, superadmin_user
):
    _, plaintext = await _seed_key(db_session, test_tenant["id"], superadmin_user["id"])
    assert await _scopes(client, plaintext) == ["admin", "read", "write"]


async def test_membership_role_caps_a_key_in_that_tenant(
    client, db_session, test_tenant, superadmin_user
):
    """A demoted superadmin with an analyst membership keeps read only."""
    from app.models import UserRole, UserTenantMembership

    db_session.add(
        UserTenantMembership(
            user_id=superadmin_user["id"],
            tenant_id=test_tenant["id"],
            role=UserRole.ANALYST,
            is_active=True,
        )
    )
    await db_session.flush()
    _, plaintext = await _seed_key(db_session, test_tenant["id"], superadmin_user["id"])
    await _set_role(db_session, superadmin_user["id"], UserRole.ADMIN)
    assert await _scopes(client, plaintext) == ["read"]


async def test_a_scope_the_key_never_had_is_not_added(
    client, db_session, test_tenant, test_user
):
    _, plaintext = await _seed_key(
        db_session, test_tenant["id"], test_user["id"], scopes=["read"]
    )
    assert await _scopes(client, plaintext) == ["read"]


# ---------------------------------------------------------------------------
# Superadmins manage every key in the tenant
# ---------------------------------------------------------------------------


def _superadmin_headers(user: dict) -> dict:
    from app.core.security import create_access_token

    token = create_access_token(
        subject=user["id"],
        additional_claims={
            "role": "superadmin",
            "tenant_id": user["tenant_id"],
        },
    )
    return {"Authorization": f"Bearer {token}", "X-Tenant-ID": str(user["tenant_id"])}


async def _another_superadmin(db_session, tenant_id: int) -> dict:
    from app.base_models import User, UserRole
    from app.core.security import get_password_hash

    email = f"second-sa-{uuid.uuid4().hex[:8]}@stratum.ai"
    user = User(
        tenant_id=tenant_id,
        email=email,
        email_hash=email,
        password_hash=get_password_hash("adminpassword123"),
        full_name="Second Admin",
        role=UserRole.SUPERADMIN,
        is_active=True,
        is_verified=True,
    )
    db_session.add(user)
    await db_session.flush()
    return {"id": user.id, "tenant_id": tenant_id}


async def test_superadmin_lists_keys_made_by_another_superadmin(
    client, db_session, superadmin_user
):
    other = await _another_superadmin(db_session, superadmin_user["tenant_id"])
    key_id, _ = await _seed_key(db_session, superadmin_user["tenant_id"], other["id"])

    resp = await client.get(_KEYS, headers=_superadmin_headers(superadmin_user))
    assert resp.status_code == 200, resp.text
    match = next((k for k in resp.json()["data"] if k["id"] == key_id), None)
    assert match is not None
    assert match["user_id"] == other["id"]


async def test_superadmin_can_deactivate_and_delete_another_users_key(
    client, db_session, superadmin_user
):
    other = await _another_superadmin(db_session, superadmin_user["tenant_id"])
    key_id, plaintext = await _seed_key(
        db_session, superadmin_user["tenant_id"], other["id"]
    )
    headers = _superadmin_headers(superadmin_user)

    off = await client.patch(f"{_KEYS}/{key_id}/deactivate", headers=headers)
    assert off.status_code == 200, off.text
    assert (
        await client.get(_WHOAMI, headers={"X-API-Key": plaintext})
    ).status_code == 401

    gone = await client.delete(f"{_KEYS}/{key_id}", headers=headers)
    assert gone.status_code == 204, gone.text


async def test_only_the_creator_can_regenerate_a_key(
    client, db_session, superadmin_user
):
    """Regenerating returns a new plaintext key that would act as its owner."""
    other = await _another_superadmin(db_session, superadmin_user["tenant_id"])
    key_id, _ = await _seed_key(db_session, superadmin_user["tenant_id"], other["id"])

    resp = await client.post(
        f"{_KEYS}/{key_id}/regenerate", headers=_superadmin_headers(superadmin_user)
    )
    assert resp.status_code == 404, resp.text


async def test_keys_of_another_tenant_stay_out_of_reach(
    client, db_session, test_tenant, test_user, superadmin_user
):
    """Managing keys is scoped to the tenant the superadmin is acting in."""
    key_id, _ = await _seed_key(db_session, test_tenant["id"], test_user["id"])
    headers = _superadmin_headers(superadmin_user)

    listed = await client.get(_KEYS, headers=headers)
    assert all(k["id"] != key_id for k in listed.json()["data"])
    off = await client.patch(f"{_KEYS}/{key_id}/deactivate", headers=headers)
    assert off.status_code == 404, off.text


async def test_regenerate_does_not_bring_back_a_deactivated_key(
    client, db_session, superadmin_user
):
    """Deactivating a key during an incident must stick; make a new one instead."""
    key_id, plaintext = await _seed_key(
        db_session, superadmin_user["tenant_id"], superadmin_user["id"]
    )
    headers = _superadmin_headers(superadmin_user)
    off = await client.patch(f"{_KEYS}/{key_id}/deactivate", headers=headers)
    assert off.status_code == 200, off.text

    regen = await client.post(f"{_KEYS}/{key_id}/regenerate", headers=headers)
    assert regen.status_code == 409, regen.text
    assert (
        await client.get(_WHOAMI, headers={"X-API-Key": plaintext})
    ).status_code == 401
