# =============================================================================
# Stratum AI - Audit Services Endpoint Integration Tests
# =============================================================================
"""Integration tests for the audit-services surface under
``/api/v1/audit-services/...``. This is a large ML-service router; these
tests cover the stable read/info/admin endpoints (health, info, metrics, and
the admin config/status/rate-limit views) plus the auth + admin gates.
"""

import pytest
from httpx import AsyncClient

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_BASE = "/api/v1/audit-services"

# GET endpoints that don't require request bodies, ML execution, or seeded data.
_SMOKE_GETS = [
    "/health",
    "/info",
    "/metrics",
    "/admin/services/status",
    "/admin/config",
    "/admin/rate-limits",
]


class TestAuth:
    @pytest.mark.parametrize("path", ["/info", "/admin/config"])
    async def test_requires_auth(self, client: AsyncClient, path):
        resp = await client.get(f"{_BASE}{path}")
        assert resp.status_code in {401, 403}


class TestSmoke:
    @pytest.mark.parametrize("path", _SMOKE_GETS)
    async def test_get_returns_200(self, authenticated_client: AsyncClient, path):
        resp = await authenticated_client.get(f"{_BASE}{path}")
        assert resp.status_code == 200, f"{path}: {resp.text}"


class TestHealth:
    async def test_health_reports_services(self, authenticated_client: AsyncClient):
        resp = await authenticated_client.get(f"{_BASE}/health")
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["status"] in {"healthy", "degraded"}
        assert isinstance(body["services"], dict)
        assert body["services"]  # at least one service reported


# =============================================================================
# Authorization and plan ownership (B-058)
# =============================================================================
async def _audit_member_headers(db_session, tenant_id: int, role_value: str) -> dict:
    from uuid import uuid4

    from app.base_models import User, UserRole
    from app.core.security import (
        create_access_token,
        encrypt_pii,
        get_password_hash,
        hash_pii_for_lookup,
    )

    email = f"audit-svc-{role_value}-{uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        full_name=encrypt_pii("Audit Services Fixture User"),
        role=UserRole(role_value),
        is_active=True,
        is_verified=True,
    )
    db_session.add(user)
    await db_session.flush()
    token = create_access_token(
        subject=user.id, additional_claims={"tenant_id": tenant_id, "role": role_value}
    )
    return {"Authorization": f"Bearer {token}", "X-Tenant-ID": str(tenant_id)}


_MANAGER_PLUS_ROUTES = [
    ("POST", "/budget/reallocation-plan/p-1/approve", None),
    ("POST", "/budget/reallocation-plan/p-1/execute", None),
    ("POST", "/budget/reallocation-plan/p-1/rollback", None),
    ("POST", "/experiments", {"name": "x"}),
    ("POST", "/experiments/e-1/start", None),
    ("POST", "/experiments/e-1/stop", None),
    ("POST", "/offline-conversions/upload", None),
]
_ADMIN_PLUS_ROUTES = [("POST", "/models/retrain", {})]
_SUPERADMIN_ROUTES = [
    ("PUT", "/admin/config/emq", {"config": {"enabled": True}}),
    ("POST", "/admin/services/emq/enable", None),
    ("POST", "/admin/services/emq/disable", None),
    ("POST", "/admin/cache/clear", None),
]


class TestAuditServicesAuthorization:
    @pytest.mark.parametrize(
        "role,denied",
        [
            ("viewer", _MANAGER_PLUS_ROUTES + _ADMIN_PLUS_ROUTES + _SUPERADMIN_ROUTES),
            ("analyst", _MANAGER_PLUS_ROUTES + _ADMIN_PLUS_ROUTES + _SUPERADMIN_ROUTES),
            ("manager", _ADMIN_PLUS_ROUTES + _SUPERADMIN_ROUTES),
            # Shared service config affects every tenant, so a tenant admin
            # must not be able to change it.
            ("admin", _SUPERADMIN_ROUTES),
        ],
    )
    async def test_role_is_enforced(
        self, client: AsyncClient, db_session, test_tenant: dict, role, denied
    ):
        headers = await _audit_member_headers(db_session, test_tenant["id"], role)
        wrong = []
        for method, path, body in denied:
            resp = await client.request(
                method, f"{_BASE}{path}", json=body, headers=headers
            )
            if resp.status_code != 403:
                wrong.append(f"{method} {path}: {role} got {resp.status_code}")
        assert not wrong, "\n".join(wrong)

    async def test_superadmin_can_change_shared_config(
        self, client: AsyncClient, superadmin_headers: dict
    ):
        resp = await client.post(
            f"{_BASE}/admin/services/emq/enable", headers=superadmin_headers
        )
        assert resp.status_code != 403, resp.text

    async def test_cannot_execute_another_tenants_plan(
        self, client: AsyncClient, db_session, test_tenant: dict, monkeypatch
    ):
        """Plan ids are not tenant-scoped in the service; the route must check."""
        from app.api.v1.endpoints import audit_services as module
        from app.services.budget_reallocation_service import (
            BudgetReallocationService,
            CampaignBudgetState,
            ReallocationStatus,
        )

        shared = BudgetReallocationService()
        plan = shared.create_plan(
            tenant_id=str(test_tenant["id"] + 10_000),
            campaigns=[
                CampaignBudgetState(
                    campaign_id=f"c{i}",
                    campaign_name=f"c{i}",
                    platform="meta",
                    current_daily_budget=100.0,
                    current_spend=100.0,
                    performance_metrics={
                        "roas": r,
                        "ctr": 0.02,
                        "cvr": 0.03,
                        "cpa": 10,
                    },
                    data_quality_score=0.95,
                )
                for i, r in enumerate([0.5, 5.0])
            ],
        )
        plan.status = ReallocationStatus.APPROVED
        monkeypatch.setattr(module, "BudgetReallocationService", lambda: shared)

        headers = await _audit_member_headers(db_session, test_tenant["id"], "admin")
        resp = await client.post(
            f"{_BASE}/budget/reallocation-plan/{plan.plan_id}/execute", headers=headers
        )

        assert resp.status_code == 404
        assert plan.status == ReallocationStatus.APPROVED
