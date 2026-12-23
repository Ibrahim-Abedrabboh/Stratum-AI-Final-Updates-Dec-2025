"""Pacing acts on the tenant the request is scoped to.

The role is checked against the active tenant (the JWT claim, which
/auth/switch-tenant changes; or a database-verified superadmin's
X-Tenant-ID), so the data must come from that same tenant, not from the
user's home tenant (``current_user.tenant_id``).

Owner decision: acknowledging, resolving and dismissing pacing alerts needs
analyst or above; viewers are read-only.
"""

import uuid
from datetime import date

import pytest
from httpx import AsyncClient
from sqlalchemy import select

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_URL = "/api/v1/pacing/targets"


def _body(name):
    return {
        "name": name,
        "metric_type": "spend",
        "target_value": 1000.0,
        "period_type": "monthly",
        "period_start": "2026-12-01",
        "period_end": "2026-12-31",
    }


async def _tenant(db, label):
    from app.base_models import Tenant

    tenant = Tenant(
        name=label, slug=f"{label}-{uuid.uuid4().hex[:6]}", plan="professional"
    )
    db.add(tenant)
    await db.flush()
    return tenant


async def _user(db, tenant_id, role):
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    email = f"scope-{uuid.uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email),
        email_hash=hash_pii_for_lookup(email),
        password_hash=get_password_hash("integration-pass-123"),
        role=UserRole(role),
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user_id, token_tenant, token_role, header_tenant=None):
    from app.core.security import create_access_token

    claims = {"role": token_role}
    if token_tenant is not None:
        claims["tenant_id"] = token_tenant
    token = create_access_token(subject=user_id, additional_claims=claims)
    headers = {"Authorization": f"Bearer {token}"}
    if header_tenant is not None:
        headers["X-Tenant-ID"] = str(header_tenant)
    return headers


async def _target(db, tenant_id, name):
    from app.models.pacing import Target, TargetMetric, TargetPeriod

    target = Target(
        tenant_id=tenant_id,
        name=name,
        metric_type=TargetMetric.SPEND,
        target_value=1000.0,
        period_type=TargetPeriod.MONTHLY,
        period_start=date(2026, 12, 1),
        period_end=date(2026, 12, 31),
    )
    db.add(target)
    await db.flush()
    return target


async def _stored_tenant(db, target_id):
    from app.models.pacing import Target

    return (
        await db.execute(
            select(Target.tenant_id).where(Target.id == uuid.UUID(target_id))
        )
    ).scalar_one()


async def test_switched_user_works_in_the_active_tenant(
    client: AsyncClient, db_session
):
    # A viewer in their home tenant A who is admin in tenant B and has
    # switched to B (the token now carries tenant B and the B role).
    home = await _tenant(db_session, "home")
    other = await _tenant(db_session, "other")
    user = await _user(db_session, home.id, "viewer")
    await _target(db_session, home.id, "Home target")
    await _target(db_session, other.id, "Other target")
    headers = _headers(user.id, token_tenant=other.id, token_role="admin")

    listed = await client.get(_URL, params={"active_only": "false"}, headers=headers)
    created = await client.post(_URL, json=_body("Made in B"), headers=headers)

    assert listed.status_code == 200, listed.text
    assert [t["name"] for t in listed.json()["targets"]] == ["Other target"]
    assert created.status_code == 200, created.text
    assert await _stored_tenant(db_session, created.json()["target"]["id"]) == other.id


async def test_verified_superadmin_acts_on_the_chosen_tenant(
    client: AsyncClient, db_session
):
    own = await _tenant(db_session, "own")
    chosen = await _tenant(db_session, "chosen")
    admin = await _user(db_session, own.id, "superadmin")
    await _target(db_session, own.id, "Own target")
    await _target(db_session, chosen.id, "Chosen target")
    # Superadmin tokens act across tenants without a tenant claim; the
    # middleware then takes the tenant from X-Tenant-ID.
    headers = _headers(admin.id, None, "superadmin", header_tenant=chosen.id)

    listed = await client.get(_URL, params={"active_only": "false"}, headers=headers)
    created = await client.post(_URL, json=_body("Made for chosen"), headers=headers)

    assert listed.status_code == 200, listed.text
    assert [t["name"] for t in listed.json()["targets"]] == ["Chosen target"]
    assert created.status_code == 200, created.text
    assert await _stored_tenant(db_session, created.json()["target"]["id"]) == chosen.id


async def test_superadmin_claim_without_database_role_gets_nothing(
    client: AsyncClient, db_session
):
    # A token that says superadmin for a user whose stored role is analyst
    # must not reach another tenant through X-Tenant-ID.
    own = await _tenant(db_session, "own")
    victim = await _tenant(db_session, "victim")
    impostor = await _user(db_session, own.id, "analyst")
    target = await _target(db_session, victim.id, "Victim target")
    headers = _headers(impostor.id, None, "superadmin", header_tenant=victim.id)

    listed = await client.get(_URL, params={"active_only": "false"}, headers=headers)
    detail = await client.get(f"{_URL}/{target.id}", headers=headers)

    assert listed.status_code == 403
    assert detail.status_code == 403


async def _alert(db, tenant_id):
    from app.models.pacing import AlertSeverity, AlertType, PacingAlert

    target = await _target(db, tenant_id, "Alerted")
    alert = PacingAlert(
        tenant_id=tenant_id,
        target_id=target.id,
        alert_type=AlertType.UNDERPACING_SPEND,
        severity=AlertSeverity.WARNING,
        title="Spend behind",
        message="Spend is behind plan",
        pacing_date=date(2026, 12, 20),
    )
    db.add(alert)
    await db.flush()
    return alert


@pytest.mark.parametrize(
    "action,body", [("acknowledge", None), ("resolve", {}), ("dismiss", {})]
)
async def test_viewers_cannot_act_on_alerts(
    client: AsyncClient, db_session, test_tenant, action, body
):
    from tests.integration.test_autopilot_rbac import _headers_for_role

    alert = await _alert(db_session, test_tenant["id"])
    headers = await _headers_for_role(db_session, test_tenant["id"], "viewer")

    resp = await client.post(
        f"/api/v1/pacing/alerts/{alert.id}/{action}", json=body, headers=headers
    )

    assert resp.status_code == 403


@pytest.mark.parametrize(
    "action,body", [("acknowledge", None), ("resolve", {}), ("dismiss", {})]
)
async def test_analysts_can_act_on_alerts(
    client: AsyncClient, db_session, test_tenant, action, body
):
    from tests.integration.test_autopilot_rbac import _headers_for_role

    alert = await _alert(db_session, test_tenant["id"])
    headers = await _headers_for_role(db_session, test_tenant["id"], "analyst")

    resp = await client.post(
        f"/api/v1/pacing/alerts/{alert.id}/{action}", json=body, headers=headers
    )

    assert resp.status_code == 200, resp.text


async def test_token_tenant_wins_over_the_header_for_superadmins(
    client: AsyncClient, db_session
):
    # With a tenant claim the middleware ignores X-Tenant-ID, so the request
    # stays in the token's tenant.
    own = await _tenant(db_session, "own")
    other = await _tenant(db_session, "other")
    admin = await _user(db_session, own.id, "superadmin")
    await _target(db_session, own.id, "Own target")
    await _target(db_session, other.id, "Other target")
    headers = _headers(admin.id, own.id, "superadmin", header_tenant=other.id)

    listed = await client.get(_URL, params={"active_only": "false"}, headers=headers)

    assert listed.status_code == 200, listed.text
    assert [t["name"] for t in listed.json()["targets"]] == ["Own target"]
