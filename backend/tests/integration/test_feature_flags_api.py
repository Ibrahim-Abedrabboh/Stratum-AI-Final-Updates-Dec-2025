# =============================================================================
# Stratum AI - Feature Flags API Integration Tests
# =============================================================================
"""Integration tests for the tenant + superadmin feature-flags API.

Exercises the real ASGI app against Postgres + Redis: tenant feature
retrieval/update with tenant-context enforcement, and the superadmin
cross-tenant routes (which gate on the ``superadmin`` role).

The superadmin route tests also guard the role-attribute fix: these
handlers previously read ``request.state.user_role`` (never set by the
tenant middleware, which populates ``request.state.role``), so every
superadmin feature-flag route returned 403 regardless of caller.
"""

import pytest
from httpx import AsyncClient

pytestmark = pytest.mark.integration


# =============================================================================
# Tenant routes
# =============================================================================
class TestTenantFeatures:
    @pytest.mark.asyncio
    async def test_get_requires_auth(self, client: AsyncClient, test_tenant: dict):
        resp = await client.get(f"/api/v1/tenant/{test_tenant['id']}/features")
        assert resp.status_code in {401, 403}

    @pytest.mark.asyncio
    async def test_get_features(
        self, authenticated_client: AsyncClient, test_tenant: dict
    ):
        resp = await authenticated_client.get(
            f"/api/v1/tenant/{test_tenant['id']}/features"
        )
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert "features" in data
        assert "categories" in data
        assert "descriptions" in data

    @pytest.mark.asyncio
    async def test_get_other_tenant_forbidden(
        self, authenticated_client: AsyncClient, test_tenant: dict
    ):
        other = test_tenant["id"] + 99999
        resp = await authenticated_client.get(f"/api/v1/tenant/{other}/features")
        assert resp.status_code == 403

    @pytest.mark.asyncio
    async def test_update_features_persists(
        self, authenticated_client: AsyncClient, test_tenant: dict
    ):
        tid = test_tenant["id"]
        updated = await authenticated_client.put(
            f"/api/v1/tenant/{tid}/features",
            json={"campaign_builder": True, "autopilot_level": 2},
        )
        assert updated.status_code == 200
        feats = updated.json()["data"]["features"]
        assert feats["campaign_builder"] is True
        assert feats["autopilot_level"] == 2

        # Override is persisted and visible on a subsequent GET.
        fetched = await authenticated_client.get(f"/api/v1/tenant/{tid}/features")
        assert fetched.json()["data"]["features"]["campaign_builder"] is True

    @pytest.mark.asyncio
    async def test_update_rejects_out_of_range(
        self, authenticated_client: AsyncClient, test_tenant: dict
    ):
        resp = await authenticated_client.put(
            f"/api/v1/tenant/{test_tenant['id']}/features",
            json={"autopilot_level": 9},  # bounded 0..2
        )
        assert resp.status_code == 422


# =============================================================================
# Superadmin routes (role-gated)
# =============================================================================
class TestSuperadminFeatures:
    @pytest.mark.asyncio
    async def test_non_superadmin_forbidden(
        self, authenticated_client: AsyncClient, test_tenant: dict
    ):
        # authenticated_client is an ADMIN, not a superadmin → 403.
        resp = await authenticated_client.get(
            f"/api/v1/superadmin/tenants/{test_tenant['id']}/features"
        )
        assert resp.status_code == 403

    @pytest.mark.asyncio
    async def test_superadmin_get_features(
        self, client: AsyncClient, superadmin_headers: dict, test_tenant: dict
    ):
        resp = await client.get(
            f"/api/v1/superadmin/tenants/{test_tenant['id']}/features",
            headers=superadmin_headers,
        )
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["tenant_id"] == test_tenant["id"]
        assert "features" in data

    @pytest.mark.asyncio
    async def test_superadmin_update_features(
        self, client: AsyncClient, superadmin_headers: dict, test_tenant: dict
    ):
        resp = await client.put(
            f"/api/v1/superadmin/tenants/{test_tenant['id']}/features",
            headers=superadmin_headers,
            json={"signal_health": True},
        )
        assert resp.status_code == 200
        assert resp.json()["data"]["features"]["signal_health"] is True

    @pytest.mark.asyncio
    async def test_superadmin_reset_features(
        self, client: AsyncClient, superadmin_headers: dict, test_tenant: dict
    ):
        resp = await client.post(
            f"/api/v1/superadmin/tenants/{test_tenant['id']}/features/reset",
            headers=superadmin_headers,
        )
        assert resp.status_code == 200
        assert "features" in resp.json()["data"]

    @pytest.mark.asyncio
    async def test_feature_metadata(
        self, client: AsyncClient, superadmin_headers: dict
    ):
        resp = await client.get(
            "/api/v1/superadmin/feature-metadata", headers=superadmin_headers
        )
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert "categories" in data
        assert "descriptions" in data


# =============================================================================
# Authorization and plan entitlements (B-040)
# =============================================================================
async def _tenant_member_headers(db_session, tenant_id: int, role_value: str) -> dict:
    from uuid import uuid4

    from app.base_models import User, UserRole
    from app.core.security import (
        create_access_token,
        encrypt_pii,
        get_password_hash,
        hash_pii_for_lookup,
    )

    email = f"flags-{role_value}-{uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        full_name=encrypt_pii("Flags Fixture User"),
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


async def _starter_tenant(db_session, slug: str) -> int:
    from app.base_models import Tenant

    tenant = Tenant(name="Starter Co", slug=slug, plan="starter")
    db_session.add(tenant)
    await db_session.flush()
    return tenant.id


class TestTenantFeatureUpdateAuthorization:
    @pytest.mark.asyncio
    @pytest.mark.parametrize("role", ["manager", "analyst", "viewer"])
    async def test_non_admin_members_cannot_update(
        self, client: AsyncClient, db_session, test_tenant: dict, role: str
    ):
        tid = test_tenant["id"]
        headers = await _tenant_member_headers(db_session, tid, role)
        resp = await client.put(
            f"/api/v1/tenant/{tid}/features",
            json={"anomaly_alerts": False},
            headers=headers,
        )
        assert resp.status_code == 403

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "escalation",
        [
            {"max_users": 9999},
            {"max_campaigns": -1},  # -1 means unlimited
            {"data_retention_days": 3650},
            {"campaign_builder": True},
            {"superadmin_profitability": True},
            {"autopilot_level": 1},  # guarded auto: executes without approval
            {"autopilot_level": 2},  # approval-required still executes
        ],
    )
    async def test_admin_cannot_raise_plan_entitlements(
        self, client: AsyncClient, db_session, escalation: dict
    ):
        tid = await _starter_tenant(db_session, f"flags-esc-{next(iter(escalation))}")
        headers = await _tenant_member_headers(db_session, tid, "admin")

        resp = await client.put(
            f"/api/v1/tenant/{tid}/features", json=escalation, headers=headers
        )
        assert resp.status_code == 403, resp.text

        feats = (
            await client.get(f"/api/v1/tenant/{tid}/features", headers=headers)
        ).json()["data"]["features"]
        field, value = next(iter(escalation.items()))
        assert feats[field] != value

    @pytest.mark.asyncio
    async def test_admin_can_lower_entitlements(self, client: AsyncClient, db_session):
        tid = await _starter_tenant(db_session, "flags-lower")
        headers = await _tenant_member_headers(db_session, tid, "admin")

        resp = await client.put(
            f"/api/v1/tenant/{tid}/features",
            json={"max_users": 2, "ai_recommendations": False, "autopilot_level": 0},
            headers=headers,
        )
        assert resp.status_code == 200, resp.text
        feats = resp.json()["data"]["features"]
        assert feats["max_users"] == 2
        assert feats["ai_recommendations"] is False

        # Turning a plan feature back on is within the plan, so allowed.
        back = await client.put(
            f"/api/v1/tenant/{tid}/features",
            json={"ai_recommendations": True},
            headers=headers,
        )
        assert back.status_code == 200, back.text
