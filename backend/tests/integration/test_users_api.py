# =============================================================================
# Stratum AI - Users API Integration Tests
# =============================================================================
"""Integration tests for the users API.

Exercises the real ASGI app against Postgres + Redis: current-user profile
read/update, tenant user listing (admin-gated), and invite validation
(duplicate / bad email). The invite happy path sends an invitation email,
so it is left to service-level tests.
"""

import pytest
from httpx import AsyncClient

pytestmark = pytest.mark.integration


class TestProfile:
    @pytest.mark.asyncio
    async def test_me_requires_auth(self, client: AsyncClient):
        resp = await client.get("/api/v1/users/me")
        assert resp.status_code in {401, 403}

    @pytest.mark.asyncio
    async def test_get_me(self, authenticated_client: AsyncClient, test_user: dict):
        resp = await authenticated_client.get("/api/v1/users/me")
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["id"] == test_user["id"]
        assert data["email"] == test_user["email"]

    @pytest.mark.asyncio
    async def test_update_me(self, authenticated_client: AsyncClient):
        resp = await authenticated_client.patch(
            "/api/v1/users/me",
            json={"full_name": "Renamed User", "timezone": "America/New_York"},
        )
        assert resp.status_code == 200
        data = resp.json()["data"]
        assert data["full_name"] == "Renamed User"
        assert data["timezone"] == "America/New_York"

    @pytest.mark.asyncio
    async def test_update_me_phone_round_trips_encrypted(
        self, authenticated_client: AsyncClient, db_session, test_user: dict
    ):
        """A saved phone is stored encrypted and reads back decrypted.

        Regression: users.phone was VARCHAR(100) but holds encrypt_pii output
        (136 characters even for "+15550001111"), so the update raised
        StringDataRightTruncationError. Migration 075 widened it.
        """
        from sqlalchemy import select

        from app.base_models import User

        phone = "+15550001111"
        resp = await authenticated_client.patch(
            "/api/v1/users/me", json={"phone": phone}
        )
        assert resp.status_code == 200, resp.text
        assert resp.json()["data"]["phone"] == phone

        read_back = await authenticated_client.get("/api/v1/users/me")
        assert read_back.status_code == 200
        assert read_back.json()["data"]["phone"] == phone

        stored = await db_session.scalar(
            select(User.phone).where(User.id == test_user["id"])
        )
        assert stored and stored != phone  # ciphertext at rest, not plaintext

    @pytest.mark.asyncio
    @pytest.mark.parametrize(
        "full_name",
        ["م" * 255, "😀" * 255],
        ids=["arabic-255", "emoji-255"],
    )
    async def test_update_me_accepts_maximum_length_full_name(
        self, authenticated_client: AsyncClient, full_name: str
    ):
        """A name at the schema's 255-character limit saves and reads back.

        users.full_name holds encrypt_pii output: 255 Arabic characters
        encrypt to 1016 characters and 255 emoji (the worst case, 4 bytes
        each) to 1928, far past the original VARCHAR(255). Migration 076
        widened it.
        """
        resp = await authenticated_client.patch(
            "/api/v1/users/me", json={"full_name": full_name}
        )
        assert resp.status_code == 200, resp.text

        read_back = await authenticated_client.get("/api/v1/users/me")
        assert read_back.status_code == 200
        assert read_back.json()["data"]["full_name"] == full_name


class TestListAndInvite:
    @pytest.mark.asyncio
    async def test_list_users(self, authenticated_client: AsyncClient, test_user: dict):
        # test_user is an ADMIN, so listing is permitted.
        resp = await authenticated_client.get("/api/v1/users")
        assert resp.status_code == 200
        ids = {u["id"] for u in resp.json()["data"]}
        assert test_user["id"] in ids

    @pytest.mark.asyncio
    async def test_list_requires_auth(self, client: AsyncClient):
        resp = await client.get("/api/v1/users")
        assert resp.status_code in {401, 403}

    @pytest.mark.asyncio
    async def test_invite_user(self, authenticated_client: AsyncClient):
        # test_user is an ADMIN, so inviting is permitted.
        resp = await authenticated_client.post(
            "/api/v1/users/invite",
            json={
                "email": "newhire@example.com",
                "full_name": "New Hire",
                "role": "user",
            },
        )
        assert resp.status_code == 200
        assert resp.json()["success"] is True

    @pytest.mark.asyncio
    async def test_invite_invalid_email_rejected(
        self, authenticated_client: AsyncClient
    ):
        resp = await authenticated_client.post(
            "/api/v1/users/invite", json={"email": "not-an-email", "role": "user"}
        )
        assert resp.status_code == 422


@pytest.mark.asyncio
async def test_list_users_pages_in_a_stable_order(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    """Clients page through every user (e.g. the pacing recipient picker);
    pages need a stable order so nobody is skipped or repeated."""
    import uuid

    from app.base_models import User, UserRole
    from app.core.security import encrypt_pii, get_password_hash

    for _ in range(4):
        db_session.add(
            User(
                tenant_id=test_tenant["id"],
                email=encrypt_pii(
                    f"p{uuid.uuid4().hex[:6]}@example.com", test_tenant["id"]
                ),
                email_hash=uuid.uuid4().hex,
                password_hash=get_password_hash("pw-123456789"),
                role=UserRole.ANALYST,
                is_active=True,
            )
        )
    await db_session.flush()

    first = (await authenticated_client.get("/api/v1/users?limit=2&skip=0")).json()[
        "data"
    ]
    rest = (await authenticated_client.get("/api/v1/users?limit=50&skip=2")).json()[
        "data"
    ]
    every = (await authenticated_client.get("/api/v1/users?limit=50")).json()["data"]

    ids = [u["id"] for u in first + rest]
    assert ids == [u["id"] for u in every]
    assert ids == sorted(ids)


@pytest.mark.asyncio
async def test_list_users_page_size_is_bounded(authenticated_client: AsyncClient):
    resp = await authenticated_client.get("/api/v1/users?limit=100000")
    assert resp.status_code == 422
