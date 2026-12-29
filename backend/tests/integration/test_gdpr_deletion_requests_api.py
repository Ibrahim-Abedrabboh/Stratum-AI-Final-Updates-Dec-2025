"""Integration tests for account deletion requests (GDPR Article 17).

Covers the request, the admin decision, tenant isolation, and that the
routes work without the Enterprise plan that gates the other GDPR tools.
"""

from datetime import datetime, timedelta, timezone

import pytest
import pytest_asyncio
from sqlalchemy import select

from app.base_models import AuditAction, AuditLog, Tenant, User, UserRole
from app.core.security import create_access_token, encrypt_pii, get_password_hash
from app.models import DataDeletionRequest
from app.models.settings import Notification

pytestmark = pytest.mark.integration

MINE = "/api/v1/gdpr/delete"
ADMIN = "/api/v1/gdpr/deletion-requests"
CONFIRM = {"confirmation": "CONFIRM_DELETE"}


async def _user(db, tenant_id: int, name: str, role=UserRole.ANALYST) -> User:
    user = User(
        tenant_id=tenant_id,
        email=encrypt_pii(f"{name}@example.com", tenant_id),
        email_hash=f"hash-{name}",
        password_hash=get_password_hash("testpassword123"),
        full_name=encrypt_pii(name, tenant_id),
        role=role,
        is_active=True,
        is_verified=True,
    )
    db.add(user)
    await db.flush()
    return user


def _headers(user: User) -> dict:
    token = create_access_token(
        subject=user.id,
        additional_claims={"tenant_id": user.tenant_id, "role": user.role.value},
    )
    return {
        "Authorization": f"Bearer {token}",
        "X-Tenant-ID": str(user.tenant_id),
    }


@pytest_asyncio.fixture
async def member(db_session, test_tenant) -> User:
    return await _user(db_session, test_tenant["id"], "marlow")


@pytest_asyncio.fixture
async def admin(db_session, test_tenant) -> User:
    return await _user(db_session, test_tenant["id"], "boss", UserRole.ADMIN)


async def _request(client, user: User) -> dict:
    resp = await client.post(MINE, headers=_headers(user))
    assert resp.status_code == 201, resp.text
    return resp.json()["data"]


class TestRequest:
    async def test_requires_auth(self, client):
        assert (await client.post(MINE)).status_code in {401, 403}

    async def test_is_recorded_and_due_in_30_days(
        self, client, db_session, member, admin
    ):
        data = await _request(client, member)
        assert data["status"] == "pending"
        due = datetime.fromisoformat(data["due_at"])
        expected = datetime.now(timezone.utc) + timedelta(days=30)
        assert abs(due - expected) < timedelta(minutes=5)

        # Recording a request erases nothing.
        await db_session.refresh(member)
        assert member.is_active and member.gdpr_anonymized_at is None

        logged = await db_session.execute(
            select(AuditLog).where(
                AuditLog.resource_type == "data_deletion_request",
                AuditLog.resource_id == str(data["id"]),
            )
        )
        assert logged.scalar_one().action == AuditAction.CREATE

        notes = (
            (
                await db_session.execute(
                    select(Notification).where(
                        Notification.tenant_id == member.tenant_id
                    )
                )
            )
            .scalars()
            .all()
        )
        assert {n.user_id for n in notes} == {admin.id}
        assert "marlow" not in notes[0].message + notes[0].title

    async def test_asking_twice_keeps_one_request(self, client, member):
        first = await _request(client, member)
        again = await client.post(MINE, headers=_headers(member))
        assert again.status_code == 200
        assert again.json()["data"]["id"] == first["id"]

    async def test_the_person_can_see_and_cancel_it(self, client, member):
        assert (await client.get(MINE, headers=_headers(member))).json()["data"] is None
        await _request(client, member)
        seen = await client.get(MINE, headers=_headers(member))
        assert seen.json()["data"]["status"] == "pending"

        gone = await client.delete(MINE, headers=_headers(member))
        assert gone.json()["data"]["status"] == "cancelled"
        assert (await client.delete(MINE, headers=_headers(member))).status_code == 404
        # A new request can follow a cancelled one.
        await _request(client, member)


class TestDecision:
    async def test_members_cannot_list_or_decide(self, client, member, admin):
        data = await _request(client, member)
        headers = _headers(member)
        assert (await client.get(ADMIN, headers=headers)).status_code == 403
        for path, body in (("approve", CONFIRM), ("reject", {"note": "no thanks"})):
            resp = await client.post(
                f"{ADMIN}/{data['id']}/{path}", json=body, headers=headers
            )
            assert resp.status_code == 403

    async def test_admin_sees_who_asked(self, client, member, admin):
        data = await _request(client, member)
        rows = (await client.get(ADMIN, headers=_headers(admin))).json()["data"]
        assert [(r["id"], r["user_email"], r["user_name"]) for r in rows] == [
            (data["id"], "marlow@example.com", "marlow")
        ]

    async def test_approving_erases_the_account(
        self, client, db_session, member, admin
    ):
        data = await _request(client, member)
        url = f"{ADMIN}/{data['id']}/approve"
        bad = await client.post(
            url, json={"confirmation": "yes"}, headers=_headers(admin)
        )
        assert bad.status_code == 422

        resp = await client.post(url, json=CONFIRM, headers=_headers(admin))
        assert resp.status_code == 200, resp.text
        assert resp.json()["data"]["status"] == "completed"
        assert resp.json()["data"]["user_email"] is None

        await db_session.refresh(member)
        assert member.gdpr_anonymized_at is not None
        assert not member.is_active
        assert member.email.startswith("ANONYMIZED_")

        again = await client.post(url, json=CONFIRM, headers=_headers(admin))
        assert again.status_code == 409

    async def test_rejecting_needs_a_reason_the_person_sees(
        self, client, db_session, member, admin
    ):
        data = await _request(client, member)
        url = f"{ADMIN}/{data['id']}/reject"
        assert (
            await client.post(url, json={"note": "  "}, headers=_headers(admin))
        ).status_code == 422

        note = "We must keep invoices until March."
        resp = await client.post(url, json={"note": note}, headers=_headers(admin))
        assert resp.json()["data"]["status"] == "rejected"
        mine = (await client.get(MINE, headers=_headers(member))).json()["data"]
        assert (mine["status"], mine["decision_note"]) == ("rejected", note)
        await db_session.refresh(member)
        assert member.gdpr_anonymized_at is None

        told = await db_session.execute(
            select(Notification).where(Notification.user_id == member.id)
        )
        assert len(told.scalars().all()) == 1

    async def test_an_admin_cannot_approve_their_own(self, client, admin):
        data = await _request(client, admin)
        resp = await client.post(
            f"{ADMIN}/{data['id']}/approve", json=CONFIRM, headers=_headers(admin)
        )
        assert resp.status_code == 403

    async def test_a_superadmin_account_is_refused(
        self, client, db_session, test_tenant, admin
    ):
        root = await _user(db_session, test_tenant["id"], "root", UserRole.SUPERADMIN)
        data = await _request(client, root)
        resp = await client.post(
            f"{ADMIN}/{data['id']}/approve", json=CONFIRM, headers=_headers(admin)
        )
        assert resp.status_code == 403

    async def test_other_tenants_requests_are_invisible(
        self, client, db_session, member
    ):
        data = await _request(client, member)
        tenant = Tenant(name="Other", slug="other-tenant", plan="professional")
        db_session.add(tenant)
        await db_session.flush()
        outsider = await _user(db_session, tenant.id, "outsider", UserRole.ADMIN)
        headers = _headers(outsider)
        assert (await client.get(ADMIN, headers=headers)).json()["data"] == []
        resp = await client.post(
            f"{ADMIN}/{data['id']}/approve", json=CONFIRM, headers=headers
        )
        assert resp.status_code == 404
        await db_session.refresh(member)
        assert member.gdpr_anonymized_at is None


async def test_direct_anonymization_closes_the_request(client, db_session, member):
    """/gdpr/anonymize erases without a decision; no request may stay open."""
    from app.services.gdpr_erasure import anonymize_user

    data = await _request(client, member)
    await anonymize_user(
        db_session, member, tenant_id=member.tenant_id, requested_by=member.id
    )
    row = await db_session.get(DataDeletionRequest, data["id"])
    await db_session.refresh(row)
    assert row.status == "completed"
