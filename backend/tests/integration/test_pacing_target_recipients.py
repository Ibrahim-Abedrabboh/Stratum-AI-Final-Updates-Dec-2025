"""Pacing target alert recipients are the tenant's own users.

Owner decision: recipients are stored as user IDs of active users in the
target's tenant; their email or phone is looked up (and decrypted) only when
an alert is sent. No personal data is stored on the target and alerts cannot
go to outside addresses. Creating a target used to drop the notification
settings entirely; it now saves them. Older free-form recipient strings keep
working until the target is edited.

Target changes require manager or above, like forecast generation.
"""

import uuid

import pytest
from httpx import AsyncClient

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_URL = "/api/v1/pacing/targets"


def _target(**extra):
    body = {
        "name": "December spend",
        "metric_type": "spend",
        "target_value": 10000.0,
        "period_type": "monthly",
        "period_start": "2026-12-01",
        "period_end": "2026-12-31",
    }
    body.update(extra)
    return body


async def _user(db, tenant_id, *, email=None, phone=None, active=True, deleted=False):
    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash

    email = email or f"u{uuid.uuid4().hex[:8]}@example.com"
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(email, tenant_id),
        email_hash=uuid.uuid4().hex,
        password_hash=get_password_hash("pw-123456789"),
        full_name="Recipient",
        # Profile phones are encrypted like emails (migration 075 widened the
        # column so the ciphertext fits).
        phone=encrypt_pii(phone, tenant_id) if phone else None,
        role=UserRole.ANALYST,
        is_active=active,
        is_verified=True,
        is_deleted=deleted,
    )
    db.add(user)
    await db.flush()
    return user


async def _other_tenant(db):
    from app.base_models import Tenant

    other = Tenant(name="Other", slug=f"o-{uuid.uuid4().hex[:6]}", plan="professional")
    db.add(other)
    await db.flush()
    return other


async def test_create_saves_notification_settings_and_recipients(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    colleague = await _user(db_session, test_tenant["id"])

    resp = await authenticated_client.post(
        _URL,
        json=_target(
            notify_slack=False,
            notify_email=True,
            notify_whatsapp=True,
            notification_recipients=[colleague.id],
        ),
    )

    assert resp.status_code == 200, resp.text
    target_id = resp.json()["target"]["id"]
    detail = (await authenticated_client.get(f"{_URL}/{target_id}")).json()["target"]
    assert detail["notify_slack"] is False
    assert detail["notify_email"] is True
    assert detail["notify_whatsapp"] is True
    assert detail["notification_recipients"] == [colleague.id]


async def test_recipient_from_another_tenant_is_rejected(
    authenticated_client: AsyncClient, db_session
):
    other = await _other_tenant(db_session)
    outsider = await _user(db_session, other.id)

    resp = await authenticated_client.post(
        _URL, json=_target(notification_recipients=[outsider.id])
    )

    assert resp.status_code == 422


@pytest.mark.parametrize("state", ["inactive", "deleted", "missing"])
async def test_recipient_must_be_an_active_user(
    authenticated_client: AsyncClient, db_session, test_tenant, state
):
    if state == "missing":
        user_id = 999_999_999
    else:
        user = await _user(
            db_session,
            test_tenant["id"],
            active=state != "inactive",
            deleted=state == "deleted",
        )
        user_id = user.id

    resp = await authenticated_client.post(
        _URL, json=_target(notification_recipients=[user_id])
    )

    assert resp.status_code == 422


async def test_free_form_addresses_are_no_longer_accepted(
    authenticated_client: AsyncClient,
):
    resp = await authenticated_client.post(
        _URL, json=_target(notification_recipients=["someone@outside.example"])
    )

    assert resp.status_code == 422


async def test_update_validates_recipients_the_same_way(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    created = await authenticated_client.post(_URL, json=_target())
    target_id = created.json()["target"]["id"]
    colleague = await _user(db_session, test_tenant["id"])
    outsider = await _user(db_session, (await _other_tenant(db_session)).id)

    bad = await authenticated_client.patch(
        f"{_URL}/{target_id}", json={"notification_recipients": [outsider.id]}
    )
    good = await authenticated_client.patch(
        f"{_URL}/{target_id}", json={"notification_recipients": [colleague.id]}
    )

    assert bad.status_code == 422
    assert good.status_code == 200, good.text
    detail = (await authenticated_client.get(f"{_URL}/{target_id}")).json()["target"]
    assert detail["notification_recipients"] == [colleague.id]


@pytest.mark.parametrize("role", ["viewer", "analyst"])
async def test_target_changes_require_manager_role(
    client: AsyncClient,
    authenticated_client: AsyncClient,
    db_session,
    test_tenant,
    role,
):
    from tests.integration.test_autopilot_rbac import _headers_for_role

    created = await authenticated_client.post(_URL, json=_target())
    target_id = created.json()["target"]["id"]
    headers = await _headers_for_role(db_session, test_tenant["id"], role)

    create = await client.post(_URL, json=_target(), headers=headers)
    update = await client.patch(
        f"{_URL}/{target_id}", json={"name": "x"}, headers=headers
    )
    delete = await client.delete(f"{_URL}/{target_id}", headers=headers)
    read = await client.get(f"{_URL}/{target_id}", headers=headers)

    assert create.status_code == 403
    assert update.status_code == 403
    assert delete.status_code == 403
    assert read.status_code == 200


async def test_alert_goes_to_the_recipients_current_contact_details(
    db_session, test_tenant, monkeypatch
):
    from datetime import date

    from app.models.pacing import (
        AlertSeverity,
        AlertType,
        PacingAlert,
        Target,
        TargetMetric,
        TargetPeriod,
    )
    from app.services.pacing.alert_service import AlertNotificationService

    tid = test_tenant["id"]
    with_phone = await _user(
        db_session, tid, email="ops@example.com", phone="+15550001111"
    )
    inactive = await _user(db_session, tid, email="gone@example.com", active=False)
    target = Target(
        tenant_id=tid,
        name="Spend",
        metric_type=TargetMetric.SPEND,
        target_value=1000.0,
        period_type=TargetPeriod.MONTHLY,
        period_start=date(2026, 12, 1),
        period_end=date(2026, 12, 31),
        notify_slack=False,
        notify_email=True,
        notify_whatsapp=True,
        # A user, a user who has since been deactivated, and one legacy
        # free-form address saved before recipients became user IDs.
        notification_recipients=[with_phone.id, inactive.id, "legacy@example.com"],
    )
    db_session.add(target)
    await db_session.flush()
    alert = PacingAlert(
        tenant_id=tid,
        target_id=target.id,
        alert_type=AlertType.UNDERPACING_SPEND,
        severity=AlertSeverity.WARNING,
        title="Spend behind",
        message="Spend is behind plan",
        pacing_date=date(2026, 12, 20),
    )
    db_session.add(alert)
    await db_session.flush()

    sent: dict = {}

    async def fake_email(self, _alert, recipients):
        sent["email"] = sorted(recipients)
        return True

    async def fake_whatsapp(self, _alert, numbers):
        sent["whatsapp"] = sorted(numbers)
        return True

    monkeypatch.setattr(AlertNotificationService, "send_email_notification", fake_email)
    monkeypatch.setattr(
        AlertNotificationService, "send_whatsapp_notification", fake_whatsapp
    )

    await AlertNotificationService(db_session, tid).notify_alert(alert)

    assert sent["email"] == ["legacy@example.com", "ops@example.com"]
    assert sent["whatsapp"] == ["+15550001111"]


async def test_target_detail_hides_legacy_addresses(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    """Older targets may still hold free-form addresses (unencrypted). Any
    signed-in user can read a target, so only user IDs are returned."""
    from datetime import date

    from app.models.pacing import Target, TargetMetric, TargetPeriod

    colleague = await _user(db_session, test_tenant["id"])
    target = Target(
        tenant_id=test_tenant["id"],
        name="Legacy",
        metric_type=TargetMetric.SPEND,
        target_value=1000.0,
        period_type=TargetPeriod.MONTHLY,
        period_start=date(2026, 12, 1),
        period_end=date(2026, 12, 31),
        notification_recipients=[colleague.id, "old@outside.example", "+15550002222"],
    )
    db_session.add(target)
    await db_session.flush()

    resp = await authenticated_client.get(f"{_URL}/{target.id}")

    assert resp.status_code == 200
    body = resp.text
    assert "old@outside.example" not in body
    assert "+15550002222" not in body
    assert resp.json()["target"]["notification_recipients"] == [colleague.id]


@pytest.mark.parametrize(
    "method,path",
    [
        ("post", "/api/v1/pacing/alerts/check"),
        ("post", "/api/v1/pacing/snapshot"),
        ("post", f"/api/v1/pacing/alerts/check-cliff/{uuid.uuid4()}"),
    ],
)
async def test_alert_runs_that_send_notifications_require_manager_role(
    client: AsyncClient, db_session, test_tenant, method, path
):
    # These create alerts (and e-mail or message the recipients) or write
    # snapshots; viewers must not be able to trigger them.
    from tests.integration.test_autopilot_rbac import _headers_for_role

    headers = await _headers_for_role(db_session, test_tenant["id"], "viewer")

    resp = await getattr(client, method)(path, headers=headers)

    assert resp.status_code == 403
