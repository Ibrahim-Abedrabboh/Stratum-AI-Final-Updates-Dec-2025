# =============================================================================
# Stratum AI - Superadmins manage API keys in any workspace
# =============================================================================
"""Superadmins are the only role allowed to manage API keys, and they act
across every tenant. Until now the key routes only ever looked at the tenant
in the superadmin's own token, so a leaked key in another workspace could not
be found or stopped without first switching into that workspace (which needs a
membership there). ``?tenant_id=`` now names the workspace for list,
deactivate and delete; a change made in another workspace is audited there.

NOTE: run with the session-scoped event loop CI uses
(``-o asyncio_default_test_loop_scope=session``).
"""

from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_BASE = "/api/v1/api-keys"
_WHOAMI = "/api/v1/programmatic/whoami"
_KEY = "stratum-anytenant-test-key-41c9"


def _headers(user: dict) -> dict:
    from app.core.security import create_access_token

    token = create_access_token(
        subject=user["id"],
        additional_claims={
            "email": user["email"],
            "role": user["role"],
            "tenant_id": user["tenant_id"],
        },
        expires_delta=timedelta(hours=1),
    )
    return {"Authorization": f"Bearer {token}"}


async def _other_tenant(db_session, slug: str) -> int:
    from app.models import Tenant

    tenant = Tenant(
        name=f"Tenant {slug}",
        slug=slug,
        plan="enterprise",
        max_users=10,
        max_campaigns=10,
    )
    db_session.add(tenant)
    await db_session.flush()
    return tenant.id


async def _seed_key(db_session, tenant_id: int, user_id: int) -> int:
    from app.core.security import hash_api_key
    from app.models import APIKey

    key = APIKey(
        tenant_id=tenant_id,
        user_id=user_id,
        name="leaked-key",
        key_hash=hash_api_key(_KEY),
        key_prefix=_KEY[:8],
        scopes=["read"],
        is_active=True,
    )
    db_session.add(key)
    await db_session.flush()
    return key.id


async def test_superadmin_lists_keys_in_another_workspace(
    client: AsyncClient, db_session, superadmin_user
):
    other = await _other_tenant(db_session, "keys-list-elsewhere")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.get(
        _BASE, params={"tenant_id": other}, headers=_headers(superadmin_user)
    )
    assert resp.status_code == 200, resp.text
    assert [k["id"] for k in resp.json()["data"]] == [key_id]


async def test_list_without_tenant_id_stays_in_own_workspace(
    client: AsyncClient, db_session, superadmin_user
):
    other = await _other_tenant(db_session, "keys-list-default")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.get(_BASE, headers=_headers(superadmin_user))
    assert resp.status_code == 200, resp.text
    assert key_id not in [k["id"] for k in resp.json()["data"]]


async def test_superadmin_deactivates_key_in_another_workspace(
    client: AsyncClient, db_session, superadmin_user
):
    other = await _other_tenant(db_session, "keys-deactivate-elsewhere")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])
    before = await client.get(_WHOAMI, headers={"X-API-Key": _KEY})
    assert before.status_code == 200, before.text

    resp = await client.patch(
        f"{_BASE}/{key_id}/deactivate",
        params={"tenant_id": other},
        headers=_headers(superadmin_user),
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["data"]["is_active"] is False

    after = await client.get(_WHOAMI, headers={"X-API-Key": _KEY})
    assert after.status_code == 401, after.text


async def test_superadmin_deletes_key_in_another_workspace(
    client: AsyncClient, db_session, superadmin_user
):
    from app.models import APIKey

    other = await _other_tenant(db_session, "keys-delete-elsewhere")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.delete(
        f"{_BASE}/{key_id}",
        params={"tenant_id": other},
        headers=_headers(superadmin_user),
    )
    assert resp.status_code == 204, resp.text
    remaining = await db_session.execute(select(APIKey.id).where(APIKey.id == key_id))
    assert remaining.scalar_one_or_none() is None


async def test_key_in_another_workspace_is_not_found_without_tenant_id(
    client: AsyncClient, db_session, superadmin_user
):
    other = await _other_tenant(db_session, "keys-default-404")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.patch(
        f"{_BASE}/{key_id}/deactivate", headers=_headers(superadmin_user)
    )
    assert resp.status_code == 404, resp.text


async def test_unknown_workspace_is_not_found(client: AsyncClient, superadmin_user):
    resp = await client.get(
        _BASE, params={"tenant_id": 99999999}, headers=_headers(superadmin_user)
    )
    assert resp.status_code == 404, resp.text


async def test_deleted_workspace_is_not_found(
    client: AsyncClient, db_session, superadmin_user
):
    from app.models import Tenant

    other = await _other_tenant(db_session, "keys-deleted-ws")
    await db_session.execute(
        update(Tenant).where(Tenant.id == other).values(is_deleted=True)
    )
    await db_session.flush()

    resp = await client.get(
        _BASE, params={"tenant_id": other}, headers=_headers(superadmin_user)
    )
    assert resp.status_code == 404, resp.text


async def test_admin_cannot_reach_another_workspace(
    client: AsyncClient, db_session, test_user, superadmin_user
):
    other = await _other_tenant(db_session, "keys-admin-blocked")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    listed = await client.get(
        _BASE, params={"tenant_id": other}, headers=_headers(test_user)
    )
    assert listed.status_code == 403, listed.text
    deleted = await client.delete(
        f"{_BASE}/{key_id}", params={"tenant_id": other}, headers=_headers(test_user)
    )
    assert deleted.status_code == 403, deleted.text


async def test_change_in_another_workspace_is_audited_there(
    client: AsyncClient, db_session, superadmin_user
):
    from app.base_models import AuditAction, AuditLog

    other = await _other_tenant(db_session, "keys-audit-elsewhere")
    first = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.patch(
        f"{_BASE}/{first}/deactivate",
        params={"tenant_id": other},
        headers=_headers(superadmin_user),
    )
    assert resp.status_code == 200, resp.text
    resp = await client.delete(
        f"{_BASE}/{first}",
        params={"tenant_id": other},
        headers=_headers(superadmin_user),
    )
    assert resp.status_code == 204, resp.text

    rows = (
        (
            await db_session.execute(
                select(AuditLog)
                .where(
                    AuditLog.tenant_id == other,
                    AuditLog.resource_type == "api_key",
                    AuditLog.resource_id == str(first),
                )
                .order_by(AuditLog.id)
            )
        )
        .scalars()
        .all()
    )
    assert [(r.action, r.user_id) for r in rows] == [
        (AuditAction.UPDATE, superadmin_user["id"]),
        (AuditAction.DELETE, superadmin_user["id"]),
    ]


async def test_create_ignores_tenant_id_and_stays_in_own_workspace(
    client: AsyncClient, db_session, superadmin_user
):
    from app.models import APIKey

    other = await _other_tenant(db_session, "keys-create-own")

    resp = await client.post(
        _BASE,
        params={"tenant_id": other},
        json={"name": "mine"},
        headers=_headers(superadmin_user),
    )
    assert resp.status_code == 201, resp.text
    tenant = await db_session.execute(
        select(APIKey.tenant_id).where(APIKey.id == resp.json()["data"]["id"])
    )
    assert tenant.scalar_one() == superadmin_user["tenant_id"]


async def test_admin_cannot_deactivate_in_another_workspace(
    client: AsyncClient, db_session, test_user, superadmin_user
):
    other = await _other_tenant(db_session, "keys-admin-deactivate")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.patch(
        f"{_BASE}/{key_id}/deactivate",
        params={"tenant_id": other},
        headers=_headers(test_user),
    )
    assert resp.status_code == 403, resp.text


async def test_out_of_range_tenant_id_is_rejected(client: AsyncClient, superadmin_user):
    resp = await client.get(
        _BASE, params={"tenant_id": 3_000_000_000}, headers=_headers(superadmin_user)
    )
    assert resp.status_code == 422, resp.text


async def test_token_without_a_workspace_cannot_target_one(
    client: AsyncClient, db_session, superadmin_user
):
    from app.core.security import create_access_token

    other = await _other_tenant(db_session, "keys-no-claim")
    await _seed_key(db_session, other, superadmin_user["id"])
    token = create_access_token(
        subject=superadmin_user["id"],
        additional_claims={"role": superadmin_user["role"]},
        expires_delta=timedelta(hours=1),
    )

    resp = await client.get(
        _BASE,
        params={"tenant_id": other},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert resp.status_code == 401, resp.text


async def test_long_request_id_does_not_block_revocation(
    client: AsyncClient, db_session, superadmin_user
):
    other = await _other_tenant(db_session, "keys-long-request-id")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.patch(
        f"{_BASE}/{key_id}/deactivate",
        params={"tenant_id": other},
        headers={**_headers(superadmin_user), "X-Request-ID": "r" * 150},
    )
    assert resp.status_code == 200, resp.text


async def test_audit_row_records_the_forwarded_client_ip(
    client: AsyncClient, db_session, superadmin_user
):
    from app.base_models import AuditLog

    other = await _other_tenant(db_session, "keys-forwarded-ip")
    key_id = await _seed_key(db_session, other, superadmin_user["id"])

    resp = await client.patch(
        f"{_BASE}/{key_id}/deactivate",
        params={"tenant_id": other},
        headers={**_headers(superadmin_user), "X-Forwarded-For": "198.51.100.7"},
    )
    assert resp.status_code == 200, resp.text
    ip = await db_session.execute(
        select(AuditLog.ip_address).where(
            AuditLog.tenant_id == other, AuditLog.resource_id == str(key_id)
        )
    )
    assert ip.scalar_one() == "198.51.100.7"
