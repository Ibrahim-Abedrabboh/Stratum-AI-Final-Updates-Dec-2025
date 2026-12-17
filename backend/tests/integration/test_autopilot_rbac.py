# =============================================================================
# Stratum AI - Autopilot RBAC Integration Tests (B-025)
# =============================================================================
"""Role checks on the autopilot and autopilot-enforcement mutation routes.

Before B-025 these routes checked only that the path tenant matched the
caller's tenant, so any member — a viewer included — could disable
enforcement, raise budget caps, toggle the kill switch, override soft blocks
or approve budget actions.

Approved policy (audit/BACKLOG-2026-12.md):
- admin and above: enforcement settings, kill switch, freeze, custom rules,
  and soft-block override confirmations (they bypass guardrails).
- manager and above: queue, approve, approve-all, dismiss and roll back.

Allowed roles must not get 403; they may still get 404/400/422 because these
tests do not seed actions or tokens — the assertion is about authorization.
"""

from uuid import uuid4

import pytest
from httpx import AsyncClient

pytestmark = pytest.mark.integration

_ADMIN_PLUS = {"admin"}
_MANAGER_PLUS = {"admin", "manager"}
_ALL_TENANT_ROLES = ["admin", "manager", "analyst", "viewer"]


def _routes(tenant_id: int) -> list[tuple[str, str, dict | None, set[str]]]:
    """(method, path, json body, roles allowed) for every guarded route."""
    enf = f"/api/v1/tenant/{tenant_id}/autopilot/enforcement"
    ap = f"/api/v1/tenant/{tenant_id}/autopilot"
    action = 999_999
    return [
        ("PUT", f"{enf}/settings", {"max_campaign_budget": 1.0}, _ADMIN_PLUS),
        ("POST", f"{enf}/kill-switch", {"enabled": False}, _ADMIN_PLUS),
        ("POST", f"{enf}/freeze", {"frozen": True, "reason": "rbac test"}, _ADMIN_PLUS),
        (
            "POST",
            f"{enf}/confirm",
            {"confirmation_token": "x", "override_reason": "rbac test"},
            _ADMIN_PLUS,
        ),
        (
            "POST",
            f"{enf}/rules",
            {"rule_type": "max_budget", "threshold": 1.0},
            _ADMIN_PLUS,
        ),
        ("DELETE", f"{enf}/rules/{uuid4()}", None, _ADMIN_PLUS),
        ("POST", f"{ap}/actions/{action}/confirm", {}, _ADMIN_PLUS),
        (
            "POST",
            f"{ap}/actions",
            {
                "action_type": "budget_increase",
                "entity_type": "campaign",
                "entity_id": "c-1",
                "platform": "meta",
                "action_json": {"amount": 1},
            },
            _MANAGER_PLUS,
        ),
        ("POST", f"{ap}/actions/{action}/approve", None, _MANAGER_PLUS),
        ("POST", f"{ap}/actions/{action}/rollback", None, _MANAGER_PLUS),
        ("POST", f"{ap}/actions/approve-all", {}, _MANAGER_PLUS),
        ("POST", f"{ap}/actions/{action}/dismiss", None, _MANAGER_PLUS),
    ]


async def _headers_for_role(db_session, tenant_id: int, role_value: str) -> dict:
    from app.base_models import User, UserRole
    from app.core.security import (
        create_access_token,
        encrypt_pii,
        get_password_hash,
        hash_pii_for_lookup,
    )

    email = f"rbac-{role_value}-{uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        full_name=encrypt_pii("RBAC Fixture User"),
        role=UserRole(role_value),
        is_active=True,
        is_verified=True,
    )
    db_session.add(user)
    await db_session.flush()

    token = create_access_token(
        subject=user.id,
        additional_claims={"tenant_id": tenant_id, "role": role_value},
    )
    return {"Authorization": f"Bearer {token}", "X-Tenant-ID": str(tenant_id)}


@pytest.mark.asyncio
@pytest.mark.parametrize("role", _ALL_TENANT_ROLES)
async def test_autopilot_mutations_enforce_role(
    client: AsyncClient, db_session, test_tenant: dict, role: str
):
    headers = await _headers_for_role(db_session, test_tenant["id"], role)

    wrong: list[str] = []
    for method, path, body, allowed in _routes(test_tenant["id"]):
        resp = await client.request(method, path, json=body, headers=headers)
        if role in allowed and resp.status_code == 403:
            wrong.append(f"{method} {path}: {role} got 403 but is allowed")
        if role not in allowed and resp.status_code != 403:
            wrong.append(
                f"{method} {path}: {role} got {resp.status_code}, expected 403"
            )

    assert not wrong, "\n".join(wrong)


@pytest.mark.asyncio
async def test_viewer_kill_switch_leaves_enforcement_enabled(
    client: AsyncClient, db_session, test_tenant: dict
):
    """The concrete exploit: a viewer must not be able to turn enforcement off."""
    tid = test_tenant["id"]
    admin = await _headers_for_role(db_session, tid, "admin")
    viewer = await _headers_for_role(db_session, tid, "viewer")
    base = f"/api/v1/tenant/{tid}/autopilot/enforcement"

    resp = await client.post(
        f"{base}/kill-switch", json={"enabled": False}, headers=viewer
    )
    assert resp.status_code == 403

    settings = await client.get(f"{base}/settings", headers=admin)
    assert settings.status_code == 200
    assert settings.json()["data"]["settings"]["enforcement_enabled"] is True
