# =============================================================================
# Stratum AI - WebSocket authorization against the real database and Redis
# =============================================================================
"""``authorize_ws_token`` must refuse whatever HTTP would refuse.

Runs under the RLS runtime role when ``STRATUM_TEST_RLS=1``, as the API does.
"""

from contextlib import asynccontextmanager

import pytest
import pytest_asyncio
from sqlalchemy import text, update

import app.auth.ws as ws_auth
from app.auth.ws import WSAuthError, authorize_ws_token
from app.base_models import Tenant, User, UserRole
from app.core.security import (
    USER_REVOCATION_PREFIX,
    blacklist_token,
    create_access_token,
    decode_token,
    get_redis_pool,
    revoke_user_tokens,
)
from app.db.tenant_context import get_current_tenant_id
from app.models import UserTenantMembership
from tests.integration.conftest import RLS_APP_ROLE, RLS_ENFORCED

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


@pytest.fixture(autouse=True)
def _use_test_session(monkeypatch, db_session):
    @asynccontextmanager
    async def session_context():
        if not RLS_ENFORCED:
            yield db_session
            return
        await db_session.execute(text(f"SET LOCAL ROLE {RLS_APP_ROLE}"))
        try:
            yield db_session
        finally:
            await db_session.execute(text("RESET ROLE"))

    monkeypatch.setattr(ws_auth, "async_session_context", session_context)


@pytest_asyncio.fixture
async def other_tenant(db_session) -> int:
    tenant = Tenant(name="Other", slug="ws-other-tenant", plan="professional")
    db_session.add(tenant)
    await db_session.flush()
    return tenant.id


def _token(user: dict, tenant_id: int, role: str | None = None) -> str:
    return create_access_token(
        user["id"],
        additional_claims={"tenant_id": tenant_id, "role": role or user["role"]},
    )


async def _set_user(db_session, user: dict, **values) -> None:
    await db_session.execute(update(User).where(User.id == user["id"]).values(**values))


async def test_active_user_is_authorized(test_user):
    identity = await authorize_ws_token(_token(test_user, test_user["tenant_id"]))
    assert identity.user_id == test_user["id"]
    assert identity.tenant_id == test_user["tenant_id"]
    assert get_current_tenant_id() is None, "tenant context must not leak"


async def test_signed_out_token_is_refused(test_user):
    token = _token(test_user, test_user["tenant_id"])
    await blacklist_token(token, decode_token(token))
    with pytest.raises(WSAuthError, match="Session has ended"):
        await authorize_ws_token(token)


async def test_user_wide_revocation_is_refused(test_user):
    token = _token(test_user, test_user["tenant_id"])
    await revoke_user_tokens(test_user["id"])
    try:
        with pytest.raises(WSAuthError, match="Session has ended"):
            await authorize_ws_token(token)
    finally:
        client = await get_redis_pool()
        await client.delete(f"{USER_REVOCATION_PREFIX}{test_user['id']}")


@pytest.mark.parametrize("values", [{"is_active": False}, {"is_deleted": True}])
async def test_closed_account_is_refused(db_session, test_user, values):
    await _set_user(db_session, test_user, **values)
    with pytest.raises(WSAuthError, match="Account is not active"):
        await authorize_ws_token(_token(test_user, test_user["tenant_id"]))


async def test_superadmin_may_target_any_tenant(superadmin_user, other_tenant):
    token = _token(superadmin_user, superadmin_user["tenant_id"])
    identity = await authorize_ws_token(token, other_tenant)
    assert identity.tenant_id == other_tenant


async def test_demoted_superadmin_loses_other_tenants(
    db_session, superadmin_user, other_tenant
):
    token = _token(superadmin_user, superadmin_user["tenant_id"])
    await _set_user(db_session, superadmin_user, role=UserRole.ADMIN)
    with pytest.raises(WSAuthError, match="No access to this tenant"):
        await authorize_ws_token(token, other_tenant)


@pytest.mark.parametrize("is_active", [True, False])
async def test_switched_tenant_needs_an_active_membership(
    db_session, test_user, other_tenant, is_active
):
    db_session.add(
        UserTenantMembership(
            user_id=test_user["id"],
            tenant_id=other_tenant,
            role=UserRole.ANALYST,
            is_active=is_active,
        )
    )
    await db_session.flush()
    token = _token(test_user, other_tenant, role="analyst")
    if is_active:
        assert (await authorize_ws_token(token)).tenant_id == other_tenant
    else:
        with pytest.raises(WSAuthError, match="No access to this tenant"):
            await authorize_ws_token(token)
