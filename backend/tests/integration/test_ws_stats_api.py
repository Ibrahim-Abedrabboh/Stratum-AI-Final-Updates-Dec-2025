# =============================================================================
# Stratum AI - WebSocket stats endpoint authorization (B-060)
# =============================================================================
"""GET /ws/stats returns connection counts for every tenant, so it is a
platform view: superadmin only.

The shared integration app mounts only the v1 API router, so this module
mounts the real-time router behind the same TenantMiddleware itself.
"""

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


@pytest_asyncio.fixture
async def rt_client(db_session):
    from fastapi import FastAPI

    from app.api.realtime import realtime_router
    from app.db.session import get_async_session
    from app.middleware.tenant import TenantMiddleware

    application = FastAPI()
    application.add_middleware(TenantMiddleware)
    application.include_router(realtime_router)

    async def _session():
        yield db_session

    application.dependency_overrides[get_async_session] = _session
    async with AsyncClient(
        transport=ASGITransport(app=application), base_url="http://testserver"
    ) as ac:
        yield ac


async def test_anonymous_is_rejected(rt_client: AsyncClient):
    resp = await rt_client.get("/ws/stats")
    assert resp.status_code in {401, 403}


async def test_tenant_admin_is_forbidden(rt_client: AsyncClient, auth_headers: dict):
    resp = await rt_client.get("/ws/stats", headers=auth_headers)
    assert resp.status_code == 403
    assert "connections_by_tenant" not in resp.text


async def test_superadmin_can_read_stats(
    rt_client: AsyncClient, superadmin_headers: dict
):
    resp = await rt_client.get("/ws/stats", headers=superadmin_headers)
    assert resp.status_code == 200, resp.text
    assert "connections_by_tenant" in resp.json()
