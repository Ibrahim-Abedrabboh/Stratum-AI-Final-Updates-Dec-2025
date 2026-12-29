# =============================================================================
# Stratum AI - Creative Assets Endpoint Integration Tests
# =============================================================================
"""Integration tests for the DB-backed ``/assets`` CRUD surface (the JSON
create/list/get/update/soft-delete paths), plus uploading a file and reading it
back through ``/assets/{id}/file``.
"""

import pytest

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_BASE = "/api/v1/assets"


def _payload(**overrides) -> dict:
    body = {
        "name": "Hero Banner",
        "asset_type": "image",
        "tags": ["spring", "sale"],
        "folder": "campaigns",
        "file_url": "https://cdn.example.com/hero.png",
    }
    body.update(overrides)
    return body


class TestAuth:
    async def test_list_requires_tenant(self, client):
        # No auth -> middleware leaves tenant_id unset -> empty/!=200-with-data.
        resp = await client.get(_BASE)
        # Unauthenticated callers must not receive another tenant's assets.
        assert resp.status_code in (200, 401)
        if resp.status_code == 200:
            assert resp.json()["data"]["total"] == 0


class TestCrud:
    async def test_create_then_get(self, authenticated_client):
        created = await authenticated_client.post(_BASE, json=_payload())
        assert created.status_code == 201, created.text
        data = created.json()["data"]
        assert data["name"] == "Hero Banner"
        assert data["asset_type"] == "image"
        assert data["tags"] == ["spring", "sale"]
        asset_id = data["id"]

        got = await authenticated_client.get(f"{_BASE}/{asset_id}")
        assert got.status_code == 200
        assert got.json()["data"]["id"] == asset_id

    async def test_list_includes_created(self, authenticated_client):
        created = await authenticated_client.post(
            _BASE, json=_payload(name="Listed Asset")
        )
        asset_id = created.json()["data"]["id"]

        listed = await authenticated_client.get(_BASE)
        assert listed.status_code == 200
        page = listed.json()["data"]
        assert page["total"] >= 1
        assert any(a["id"] == asset_id for a in page["items"])

    async def test_list_filter_by_asset_type(self, authenticated_client):
        await authenticated_client.post(_BASE, json=_payload(asset_type="video"))
        resp = await authenticated_client.get(_BASE, params={"asset_type": "video"})
        assert resp.status_code == 200
        assert all(a["asset_type"] == "video" for a in resp.json()["data"]["items"])

    async def test_update(self, authenticated_client):
        created = await authenticated_client.post(_BASE, json=_payload())
        asset_id = created.json()["data"]["id"]

        resp = await authenticated_client.patch(
            f"{_BASE}/{asset_id}", json={"name": "Renamed", "folder": "archive"}
        )
        assert resp.status_code == 200
        body = resp.json()["data"]
        assert body["name"] == "Renamed"
        assert body["folder"] == "archive"

    async def test_soft_delete_then_404(self, authenticated_client):
        created = await authenticated_client.post(_BASE, json=_payload())
        asset_id = created.json()["data"]["id"]

        deleted = await authenticated_client.delete(f"{_BASE}/{asset_id}")
        assert deleted.status_code == 204

        # Soft-deleted assets are no longer retrievable.
        gone = await authenticated_client.get(f"{_BASE}/{asset_id}")
        assert gone.status_code == 404

    async def test_get_missing_404(self, authenticated_client):
        resp = await authenticated_client.get(f"{_BASE}/99999999")
        assert resp.status_code == 404


class TestValidation:
    async def test_invalid_asset_type_422(self, authenticated_client):
        resp = await authenticated_client.post(
            _BASE, json=_payload(asset_type="hologram")
        )
        assert resp.status_code == 422

    async def test_missing_file_url_422(self, authenticated_client):
        body = _payload()
        del body["file_url"]
        resp = await authenticated_client.post(_BASE, json=body)
        assert resp.status_code == 422


PNG = b"\x89PNG\r\n\x1a\n-test-image"


@pytest.fixture
def upload_dir(tmp_path, monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "asset_storage_backend", "local")
    monkeypatch.setattr(settings, "asset_upload_dir", str(tmp_path))
    return tmp_path


async def _upload(client, name="hero.png", body=PNG, mime="image/png") -> dict:
    resp = await client.post(f"{_BASE}/upload", files={"file": (name, body, mime)})
    assert resp.status_code == 201, resp.text
    return resp.json()["data"]


class TestAssetFile:
    async def test_owner_reads_back_the_uploaded_image(
        self, authenticated_client, upload_dir
    ):
        asset = await _upload(authenticated_client)

        resp = await authenticated_client.get(f"{_BASE}/{asset['id']}/file")

        assert resp.status_code == 200
        assert resp.content == PNG
        assert resp.headers["content-type"] == "image/png"
        assert resp.headers["content-disposition"].startswith("inline")
        assert "no-store" in resp.headers["cache-control"]

    async def test_another_tenant_gets_404(
        self, authenticated_client, db_session, upload_dir
    ):
        from app.base_models import Tenant, User, UserRole
        from app.core.security import create_access_token

        asset = await _upload(authenticated_client)
        other = Tenant(name="Other", slug="other-tenant", plan="professional")
        db_session.add(other)
        await db_session.flush()
        outsider = User(
            tenant_id=other.id,
            email="outsider@example.com",
            email_hash="outsider@example.com",
            password_hash="x",
            role=UserRole.ADMIN,
            is_active=True,
            is_verified=True,
        )
        db_session.add(outsider)
        await db_session.flush()
        token = create_access_token(
            subject=outsider.id,
            additional_claims={"tenant_id": other.id, "role": "admin"},
        )

        resp = await authenticated_client.get(
            f"{_BASE}/{asset['id']}/file",
            headers={
                "Authorization": f"Bearer {token}",
                "X-Tenant-ID": str(asset["tenant_id"]),
            },
        )

        assert resp.status_code == 404
        assert PNG not in resp.content

    async def test_signed_out_gets_401(self, authenticated_client, upload_dir):
        asset = await _upload(authenticated_client)
        del authenticated_client.headers["Authorization"]
        resp = await authenticated_client.get(f"{_BASE}/{asset['id']}/file")
        assert resp.status_code == 401

    @pytest.mark.parametrize(
        ("name", "mime"), [("a.html", "text/html"), ("a.svg", "image/svg+xml")]
    )
    async def test_files_that_can_run_scripts_are_downloads(
        self, authenticated_client, upload_dir, name, mime
    ):
        asset = await _upload(authenticated_client, name, b"<svg/>", mime)
        resp = await authenticated_client.get(f"{_BASE}/{asset['id']}/file")
        assert resp.status_code == 200
        assert resp.headers["content-disposition"].startswith("attachment")
        assert resp.headers["x-content-type-options"] == "nosniff"

    async def test_deleted_asset_404(self, authenticated_client, upload_dir):
        asset = await _upload(authenticated_client)
        await authenticated_client.delete(f"{_BASE}/{asset['id']}")
        resp = await authenticated_client.get(f"{_BASE}/{asset['id']}/file")
        assert resp.status_code == 404

    async def test_external_link_404(self, authenticated_client, upload_dir):
        created = await authenticated_client.post(_BASE, json=_payload())
        asset_id = created.json()["data"]["id"]
        resp = await authenticated_client.get(f"{_BASE}/{asset_id}/file")
        assert resp.status_code == 404

    async def test_file_missing_from_storage_404(
        self, authenticated_client, upload_dir
    ):
        asset = await _upload(authenticated_client)
        for stored in upload_dir.rglob("*.png"):
            stored.unlink()
        resp = await authenticated_client.get(f"{_BASE}/{asset['id']}/file")
        assert resp.status_code == 404
