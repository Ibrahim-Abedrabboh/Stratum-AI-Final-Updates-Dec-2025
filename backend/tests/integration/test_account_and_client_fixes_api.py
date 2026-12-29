"""Integration tests for routes the frontend called but the API did not serve.

Changing your own password, making an assigned person a client's primary
contact, deleting a campaign draft, and portal requests from the people the
portal is for (linked through ``users.client_id``).
"""

import uuid

import pytest
import pytest_asyncio
from sqlalchemy import select

from app.base_models import AuditLog, User, UserRole
from app.core.security import create_access_token, get_password_hash, verify_password
from app.models.client import Client, ClientAssignment, ClientRequest

pytestmark = pytest.mark.integration

OLD, NEW = "OldPassw0rd", "NewPassw0rd"


async def _user(db, tenant_id, name, role, client_id=None) -> User:
    user = User(
        tenant_id=tenant_id,
        email=f"{name}@example.com",
        email_hash=f"hash-{name}",
        password_hash=get_password_hash(OLD),
        role=role,
        client_id=client_id,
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
    return {"Authorization": f"Bearer {token}", "X-Tenant-ID": str(user.tenant_id)}


@pytest_asyncio.fixture
async def brand(db_session, test_tenant) -> Client:
    row = Client(tenant_id=test_tenant["id"], name="Brand", slug="brand")
    db_session.add(row)
    await db_session.flush()
    return row


@pytest_asyncio.fixture
async def admin(db_session, test_tenant) -> User:
    return await _user(db_session, test_tenant["id"], "boss", UserRole.ADMIN)


class TestChangePassword:
    URL = "/api/v1/users/me/password"

    @pytest_asyncio.fixture(autouse=True)
    async def _no_lockout_left_over(self):
        """Redis outlives the database, whose user ids start again each run."""
        from app.core.security import get_redis_pool

        redis = await get_redis_pool()
        keys = [k async for k in redis.scan_iter(match="*password-change:*")]
        if keys:
            await redis.delete(*keys)

    async def test_requires_auth(self, client):
        body = {"current_password": OLD, "new_password": NEW}
        assert (await client.post(self.URL, json=body)).status_code in {401, 403}

    async def test_changes_it_and_ends_sessions(self, client, db_session, admin):
        headers = _headers(admin)
        resp = await client.post(
            self.URL,
            json={"current_password": OLD, "new_password": NEW},
            headers=headers,
        )
        assert resp.status_code == 200, resp.text
        await db_session.refresh(admin)
        assert verify_password(NEW, admin.password_hash)
        # The token used for the change is no longer valid either.
        assert (
            await client.get("/api/v1/users/me", headers=headers)
        ).status_code == 401
        logged = await db_session.execute(
            select(AuditLog).where(
                AuditLog.user_id == admin.id, AuditLog.resource_type == "password"
            )
        )
        assert logged.scalar_one().new_value is None

    async def test_wrong_current_password_is_refused_then_locked(
        self, client, db_session, test_tenant
    ):
        user = await _user(
            db_session, test_tenant["id"], f"u{uuid.uuid4().hex}", UserRole.ANALYST
        )
        codes = []
        for _ in range(12):
            resp = await client.post(
                self.URL,
                json={"current_password": "Wrong1234", "new_password": NEW},
                headers=_headers(user),
            )
            codes.append(resp.status_code)
        assert codes[0] == 400
        assert codes[-1] == 429
        await db_session.refresh(user)
        assert verify_password(OLD, user.password_hash)

    @pytest.mark.parametrize(
        "weak", ["short1A", "alllower1", "ALLUPPER1", "NoDigits", OLD]
    )
    async def test_weak_or_unchanged_password_is_refused(self, client, admin, weak):
        resp = await client.post(
            self.URL,
            json={"current_password": OLD, "new_password": weak},
            headers=_headers(admin),
        )
        assert resp.status_code == 422


class TestPrimaryAssignment:
    async def test_only_one_person_is_primary(
        self, client, db_session, test_tenant, admin, brand
    ):
        rows = []
        for name, primary in (("ana", True), ("ben", False)):
            person = await _user(db_session, test_tenant["id"], name, UserRole.ANALYST)
            row = ClientAssignment(
                user_id=person.id, client_id=brand.id, is_primary=primary
            )
            db_session.add(row)
            rows.append(row)
        await db_session.flush()
        ana, ben = rows

        resp = await client.patch(
            f"/api/v1/clients/{brand.id}/assignments/{ben.user_id}",
            json={"is_primary": True},
            headers=_headers(admin),
        )
        assert resp.status_code == 200, resp.text
        await db_session.refresh(ana)
        await db_session.refresh(ben)
        assert (ana.is_primary, ben.is_primary) == (False, True)

    async def test_needs_an_assignment_and_permission(
        self, client, db_session, test_tenant, admin, brand
    ):
        analyst = await _user(db_session, test_tenant["id"], "cy", UserRole.ANALYST)
        url = f"/api/v1/clients/{brand.id}/assignments/{analyst.id}"
        body = {"is_primary": True}
        missing = await client.patch(url, json=body, headers=_headers(admin))
        assert missing.status_code == 404
        denied = await client.patch(url, json=body, headers=_headers(analyst))
        assert denied.status_code == 403


class TestPortalRequest:
    URL = "/api/v1/clients/portal/requests"

    @pytest.mark.parametrize(
        "sent,stored",
        [
            ("budget_change", "adjust_budget"),
            ("targeting_change", "change_targeting"),
            ("pause_campaign", "pause_campaign"),
            ("general", "other"),
        ],
    )
    async def test_portal_user_can_send_one(
        self, client, db_session, test_tenant, brand, sent, stored
    ):
        viewer = await _user(
            db_session, test_tenant["id"], "viewer", UserRole.VIEWER, brand.id
        )
        resp = await client.post(
            self.URL,
            json={"type": sent, "campaign_name": "Spring", "description": "Please"},
            headers=_headers(viewer),
        )
        assert resp.status_code == 200, resp.text
        row = (
            await db_session.execute(
                select(ClientRequest).where(ClientRequest.requested_by == viewer.id)
            )
        ).scalar_one()
        assert row.client_id == brand.id
        assert row.request_type.value == stored

    async def test_someone_without_a_client_cannot(
        self, client, db_session, test_tenant
    ):
        viewer = await _user(db_session, test_tenant["id"], "stray", UserRole.VIEWER)
        resp = await client.post(
            self.URL,
            json={"type": "general", "description": "x"},
            headers=_headers(viewer),
        )
        assert resp.status_code == 403


class TestDeleteDraft:
    @pytest_asyncio.fixture
    async def draft(self, db_session, test_tenant):
        from app.models.campaign_builder import CampaignDraft

        row = CampaignDraft(
            tenant_id=test_tenant["id"], platform="meta", name="D", draft_json={}
        )
        db_session.add(row)
        await db_session.flush()
        return row

    def _url(self, tenant_id, draft_id):
        return f"/api/v1/campaign-builder/tenant/{tenant_id}/campaign-drafts/{draft_id}"

    async def test_deletes_a_draft_once(self, client, test_tenant, admin, draft):
        url = self._url(test_tenant["id"], draft.id)
        assert (await client.delete(url, headers=_headers(admin))).status_code == 200
        assert (await client.delete(url, headers=_headers(admin))).status_code == 404

    async def test_a_published_draft_is_kept(
        self, client, db_session, test_tenant, admin, draft
    ):
        from app.models.campaign_builder import DraftStatus

        draft.status = DraftStatus.PUBLISHED
        await db_session.flush()
        resp = await client.delete(
            self._url(test_tenant["id"], draft.id), headers=_headers(admin)
        )
        assert resp.status_code == 400

    async def test_wrong_tenant(self, client, test_tenant, admin, draft):
        resp = await client.delete(
            self._url(test_tenant["id"] + 1, draft.id), headers=_headers(admin)
        )
        assert resp.status_code == 403
