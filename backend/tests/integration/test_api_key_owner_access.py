# =============================================================================
# Stratum AI - API keys end with their owner's access
# =============================================================================
"""An API key acts for the user who created it. Removing, deactivating or
demoting that user must end the key too; before this, keys kept working until
someone deactivated each one by hand.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import update

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_WHOAMI = "/api/v1/programmatic/whoami"
_KEY = "stratum-owner-test-key-7f3a"


async def _seed_key(db_session, tenant_id: int, user_id: int) -> int:
    from app.core.security import hash_api_key
    from app.models import APIKey

    key = APIKey(
        tenant_id=tenant_id,
        user_id=user_id,
        name="owner-test-key",
        key_hash=hash_api_key(_KEY),
        key_prefix=_KEY[:8],
        scopes=["read"],
        is_active=True,
    )
    db_session.add(key)
    await db_session.flush()
    return key.id


async def _set_user(db_session, user_id: int, **values) -> None:
    from app.models import User

    await db_session.execute(update(User).where(User.id == user_id).values(**values))
    await db_session.flush()


@pytest_asyncio.fixture
async def owned_key(db_session, test_tenant, test_user) -> dict:
    key_id = await _seed_key(db_session, test_tenant["id"], test_user["id"])
    return {"id": key_id, "user_id": test_user["id"]}


async def _whoami(client: AsyncClient):
    return await client.get(_WHOAMI, headers={"X-API-Key": _KEY})


async def test_key_works_while_owner_is_active(client: AsyncClient, owned_key):
    resp = await _whoami(client)
    assert resp.status_code == 200, resp.text


async def test_removed_owner_ends_key(client: AsyncClient, db_session, owned_key):
    await _set_user(db_session, owned_key["user_id"], is_deleted=True)
    resp = await _whoami(client)
    assert resp.status_code == 401, resp.text


async def test_deactivated_owner_ends_key(client: AsyncClient, db_session, owned_key):
    await _set_user(db_session, owned_key["user_id"], is_active=False)
    resp = await _whoami(client)
    assert resp.status_code == 401, resp.text


async def test_reactivated_owner_restores_key(
    client: AsyncClient, db_session, owned_key
):
    """The key itself was never revoked, so it follows its owner back."""
    await _set_user(db_session, owned_key["user_id"], is_active=False)
    assert (await _whoami(client)).status_code == 401
    await _set_user(db_session, owned_key["user_id"], is_active=True)
    assert (await _whoami(client)).status_code == 200


async def test_superadmin_key_in_other_tenant_works(
    client: AsyncClient, db_session, test_tenant, superadmin_user
):
    await _seed_key(db_session, test_tenant["id"], superadmin_user["id"])
    resp = await _whoami(client)
    assert resp.status_code == 200, resp.text


async def test_demoted_superadmin_key_in_other_tenant_ends(
    client: AsyncClient, db_session, test_tenant, superadmin_user
):
    """A demoted superadmin has no access to the tenant the key lives in."""
    from app.models import UserRole

    await _seed_key(db_session, test_tenant["id"], superadmin_user["id"])
    await _set_user(db_session, superadmin_user["id"], role=UserRole.ADMIN)
    resp = await _whoami(client)
    assert resp.status_code == 401, resp.text


async def test_member_of_key_tenant_keeps_key_after_demotion(
    client: AsyncClient, db_session, test_tenant, superadmin_user
):
    """An active membership in the key's tenant still counts as access."""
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
    await _seed_key(db_session, test_tenant["id"], superadmin_user["id"])
    await _set_user(db_session, superadmin_user["id"], role=UserRole.ADMIN)
    resp = await _whoami(client)
    assert resp.status_code == 200, resp.text


async def _other_tenant(db_session, slug: str) -> int:
    from app.models import Tenant

    tenant = Tenant(
        name=f"Tenant {slug}",
        slug=slug,
        plan="enterprise",
        max_users=10,
        max_campaigns=10,
    )
    db_session.add(tenant)
    await db_session.flush()
    return tenant.id


async def _delete_tenant(db_session, tenant_id: int) -> None:
    from app.models import Tenant

    await db_session.execute(
        update(Tenant).where(Tenant.id == tenant_id).values(is_deleted=True)
    )
    await db_session.flush()


async def test_owner_whose_home_tenant_is_deleted_loses_key_elsewhere(
    client: AsyncClient, db_session, test_tenant, test_user
):
    """Deleting a tenant ends its users, even keys they hold in a live tenant."""
    from app.models import UserRole, UserTenantMembership

    live_id = await _other_tenant(db_session, "api-key-live-tenant")
    db_session.add(
        UserTenantMembership(
            user_id=test_user["id"],
            tenant_id=live_id,
            role=UserRole.ADMIN,
            is_active=True,
        )
    )
    await db_session.flush()
    await _seed_key(db_session, live_id, test_user["id"])
    assert (await _whoami(client)).status_code == 200

    await _delete_tenant(db_session, test_tenant["id"])
    resp = await _whoami(client)
    assert resp.status_code == 401, resp.text


async def test_superadmin_keeps_key_when_home_tenant_is_deleted(
    client: AsyncClient, db_session, test_tenant, superadmin_user
):
    """Superadmins are platform accounts, not members of their home tenant."""
    await _seed_key(db_session, test_tenant["id"], superadmin_user["id"])
    await _delete_tenant(db_session, superadmin_user["tenant_id"])
    resp = await _whoami(client)
    assert resp.status_code == 200, resp.text


async def test_inactive_membership_does_not_keep_key(
    client: AsyncClient, db_session, test_tenant, superadmin_user
):
    from app.models import UserRole, UserTenantMembership

    db_session.add(
        UserTenantMembership(
            user_id=superadmin_user["id"],
            tenant_id=test_tenant["id"],
            role=UserRole.ANALYST,
            is_active=False,
        )
    )
    await db_session.flush()
    await _seed_key(db_session, test_tenant["id"], superadmin_user["id"])
    await _set_user(db_session, superadmin_user["id"], role=UserRole.ADMIN)
    resp = await _whoami(client)
    assert resp.status_code == 401, resp.text
