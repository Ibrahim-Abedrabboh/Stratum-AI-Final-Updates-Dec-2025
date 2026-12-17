"""RLS phase 1: every transaction carries the authenticated tenant.

Reads the transaction-local settings back from PostgreSQL, so these tests
prove what ``current_tenant_id()`` will see once the app stops connecting
as a superuser.
"""

import pytest
from fastapi import Depends, FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import tenant_context as tc

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_READ = text(
    "SELECT current_tenant_id() AS tenant, is_superadmin() AS sa, "
    "current_setting('app.tenant_id', true) AS raw"
)


async def _read(session: AsyncSession):
    return (await session.execute(_READ)).one()


async def test_no_context_reads_tenant_zero(async_engine):
    async with AsyncSession(async_engine) as s:
        row = await _read(s)
    assert row.tenant == 0
    assert row.sa is False


async def test_scope_sets_transaction_local_tenant(async_engine):
    with tc.tenant_scope(42):
        async with AsyncSession(async_engine) as s:
            assert (await _read(s)).tenant == 42
            await s.commit()
            # A new transaction in the same scope gets the context again.
            assert (await _read(s)).tenant == 42
    # Outside the scope a fresh transaction on a pooled connection sees nothing.
    async with AsyncSession(async_engine) as s:
        assert (await _read(s)).tenant == 0


def test_sync_session_gets_context(sync_engine):
    from sqlalchemy.orm import Session

    with tc.tenant_scope(8):
        with Session(sync_engine) as s:
            assert s.execute(_READ).one().tenant == 8
    with Session(sync_engine) as s:
        assert s.execute(_READ).one().tenant == 0


async def test_apply_to_session_updates_open_transaction(async_engine):
    async with AsyncSession(async_engine) as s:
        assert (await _read(s)).tenant == 0
        with tc.tenant_scope(17):
            await tc.apply_to_session(s)
            assert (await _read(s)).tenant == 17


async def test_request_runs_with_jwt_tenant(async_engine, test_user, test_tenant):
    """TenantMiddleware puts the JWT tenant on every transaction of the request."""
    from app.core.security import create_access_token
    from app.middleware.tenant import TenantMiddleware

    app = FastAPI()
    app.add_middleware(TenantMiddleware)

    async def _session():
        async with AsyncSession(async_engine) as s:
            yield s

    @app.get("/api/v1/_rls_probe")
    async def probe(db: AsyncSession = Depends(_session)):
        row = await _read(db)
        return {"tenant": row.tenant, "sa": row.sa}

    token = create_access_token(
        subject=test_user["id"],
        additional_claims={"tenant_id": test_tenant["id"], "role": "superadmin"},
    )
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        res = await client.get(
            "/api/v1/_rls_probe", headers={"Authorization": f"Bearer {token}"}
        )
    assert res.status_code == 200, res.text
    # The JWT says superadmin, but only a database check may set the flag.
    assert res.json() == {"tenant": test_tenant["id"], "sa": False}
    assert tc.get_current_tenant_id() is None


async def test_db_verified_superadmin_sets_flag(
    async_engine, db_session, superadmin_user
):
    """require_super_admin verifies the role in the database, then sets the flag."""
    from unittest.mock import MagicMock

    from app.auth.permissions import require_super_admin

    request = MagicMock()
    request.state.user_id = superadmin_user["id"]
    token = tc.set_current_tenant(None)
    try:
        await require_super_admin(request, db_session)
        assert tc.is_superadmin_verified() is True
        assert (await _read(db_session)).sa is True
    finally:
        tc._superadmin_verified.set(False)
        tc.reset_current_tenant(token)


async def test_header_tenant_is_not_trusted_from_jwt_role_alone(
    async_engine, test_user, test_tenant
):
    """A superadmin JWT naming another tenant in X-Tenant-ID keeps its own DB scope.

    The header is honoured for the database only after require_super_admin
    has verified the role against the users table.
    """
    from app.core.security import create_access_token
    from app.middleware.tenant import TenantMiddleware

    app = FastAPI()
    app.add_middleware(TenantMiddleware)

    async def _session():
        async with AsyncSession(async_engine) as s:
            yield s

    @app.get("/api/v1/_rls_probe")
    async def probe(db: AsyncSession = Depends(_session)):
        return {"tenant": (await _read(db)).tenant}

    token = create_access_token(
        subject=test_user["id"],
        # Superadmin token without a tenant claim: the middleware then takes
        # the tenant from X-Tenant-ID, trusting the role claim alone.
        additional_claims={"role": "superadmin"},
    )
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        res = await client.get(
            "/api/v1/_rls_probe",
            headers={
                "Authorization": f"Bearer {token}",
                "X-Tenant-ID": str(test_tenant["id"]),
            },
        )
    assert res.status_code == 200, res.text
    # Unverified, so the database context stays empty (tenant 0).
    assert res.json() == {"tenant": 0}


async def test_no_context_is_written_explicitly(async_engine):
    """after_begin always writes the settings, so fail-closed never relies on reset."""
    async with AsyncSession(async_engine) as s:
        raw = (await _read(s)).raw
    assert raw == ""


def test_tenant_change_inside_one_transaction_is_applied(sync_engine):
    """Sweeps switch tenant between iterations of one transaction (phase 3)."""
    from sqlalchemy.orm import Session

    with Session(sync_engine) as s:
        with tc.tenant_scope(3):
            assert s.execute(_READ).one().tenant == 3
            with tc.tenant_scope(4):
                assert s.execute(_READ).one().tenant == 4
            assert s.execute(_READ).one().tenant == 3


def test_core_connection_gets_context(sync_engine):
    """A raw engine connection (no ORM session) is scoped too."""
    with tc.tenant_scope(6):
        with sync_engine.begin() as conn:
            assert conn.execute(_READ).one().tenant == 6
    with sync_engine.begin() as conn:
        assert conn.execute(_READ).one().tenant == 0


async def test_async_tenant_change_inside_one_transaction(async_engine):
    async with AsyncSession(async_engine) as s:
        with tc.tenant_scope(11):
            assert (await _read(s)).tenant == 11
            with tc.tenant_scope(12):
                assert (await _read(s)).tenant == 12


async def _probe_app(db_session, dependency):
    from fastapi import FastAPI

    from app.middleware.tenant import TenantMiddleware

    app = FastAPI()
    app.add_middleware(TenantMiddleware)

    async def _session():
        yield db_session

    from app.db.session import get_async_session

    app.dependency_overrides[get_async_session] = _session

    @app.get("/api/v1/_probe", dependencies=[Depends(dependency)])
    async def probe(db: AsyncSession = Depends(get_async_session)):
        return {"sa": (await _read(db)).sa}

    return app


async def _call(app, token):
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://testserver"
    ) as client:
        return await client.get(
            "/api/v1/_probe", headers={"Authorization": f"Bearer {token}"}
        )


async def test_plain_route_does_not_lift_rls_for_a_superadmin(
    async_engine, db_session, superadmin_user
):
    """Tenancy review F1: being a superadmin is not enough; the route must ask."""
    from app.auth.deps import get_current_user
    from app.core.security import create_access_token

    token = create_access_token(
        subject=superadmin_user["id"], additional_claims={"role": "superadmin"}
    )
    res = await _call(await _probe_app(db_session, get_current_user), token)
    assert res.status_code == 200, res.text
    assert res.json() == {"sa": False}


async def test_superadmin_dependency_lifts_rls(
    async_engine, db_session, superadmin_user
):
    from app.auth.deps import require_superadmin
    from app.core.security import create_access_token

    token = create_access_token(
        subject=superadmin_user["id"], additional_claims={"role": "superadmin"}
    )
    res = await _call(await _probe_app(db_session, require_superadmin()), token)
    assert res.status_code == 200, res.text
    assert res.json() == {"sa": True}
