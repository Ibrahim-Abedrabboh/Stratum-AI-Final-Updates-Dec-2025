"""Connecting Google Analytics 4: who may finish the flow, and what is kept."""

from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlparse

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models.ga4 import GA4Connection
from app.services.encryption import decrypt_token
from app.services.ga4 import client as ga4

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

BASE = "/api/v1/oauth/ga4"
PROPERTIES = [
    {"id": "111", "name": "Shop", "account": "Acme"},
    {"id": "222", "name": "Blog", "account": "Acme"},
]


@pytest.fixture(autouse=True)
def google(monkeypatch):
    """Google with one signed-in person who can read two properties."""
    monkeypatch.setattr(settings, "ga4_client_id", "client-id")
    monkeypatch.setattr(settings, "ga4_client_secret", "client-secret")
    tokens = ga4.GA4Tokens("at", "refresh-1", frozenset({ga4.SCOPE}))
    fakes = {
        "exchange_code": AsyncMock(return_value=tokens),
        "access_token_from": AsyncMock(return_value="at"),
        "list_properties": AsyncMock(return_value=PROPERTIES),
        "revoke": AsyncMock(),
    }
    for name, fake in fakes.items():
        monkeypatch.setattr(ga4, name, fake)
    return fakes


async def _start(client) -> str:
    resp = await client.post(f"{BASE}/authorize")
    assert resp.status_code == 200, resp.text
    url = resp.json()["data"]["authorization_url"]
    return parse_qs(urlparse(url).query)["state"][0]


async def _connect(client):
    state = await _start(client)
    return await client.post(f"{BASE}/complete", json={"code": "c", "state": state})


async def _stored(db, tenant):
    return (
        await db.execute(
            select(GA4Connection).where(GA4Connection.tenant_id == tenant["id"])
        )
    ).scalar_one_or_none()


async def test_connect_choose_and_disconnect(
    authenticated_client, db_session, test_tenant, google
):
    before = await authenticated_client.get(BASE)
    assert before.json()["data"]["status"] == "disconnected"

    connected = await _connect(authenticated_client)
    assert connected.status_code == 200, connected.text
    assert connected.json()["data"]["status"] == "pending_property"
    row = await _stored(db_session, test_tenant)
    assert "refresh-1" not in row.refresh_token_encrypted
    assert decrypt_token(row.refresh_token_encrypted, test_tenant["id"]) == "refresh-1"

    listed = await authenticated_client.get(f"{BASE}/properties")
    assert [p["id"] for p in listed.json()["data"]] == ["111", "222"]

    chosen = await authenticated_client.put(
        f"{BASE}/property", json={"property_id": "111"}
    )
    assert chosen.json()["data"]["status"] == "connected"
    assert chosen.json()["data"]["property_name"] == "Shop"

    ended = await authenticated_client.delete(BASE)
    assert ended.json()["data"]["status"] == "disconnected"
    google["revoke"].assert_awaited_once_with("refresh-1")
    assert await _stored(db_session, test_tenant) is None


async def test_only_the_admin_who_started_can_finish(
    authenticated_client, db_session, test_tenant, test_user, google
):
    """A link started by someone else must not attach this admin's Analytics
    to that person's workspace, nor theirs to this one."""
    from app.api.v1.endpoints.ga4 import GA4OAuthState

    store = GA4OAuthState()
    for tenant_id, user_id in (
        (test_tenant["id"], test_user["id"] + 1),
        (test_tenant["id"] + 1, test_user["id"]),
    ):
        state = await store.create_state(tenant_id, user_id, "https://app.example")
        resp = await authenticated_client.post(
            f"{BASE}/complete", json={"code": "c", "state": state.state_token}
        )
        assert resp.status_code == 400

    google["exchange_code"].assert_not_awaited()
    assert await _stored(db_session, test_tenant) is None


async def test_a_state_works_once(authenticated_client):
    state = await _start(authenticated_client)
    body = {"code": "c", "state": state}
    assert (
        await authenticated_client.post(f"{BASE}/complete", json=body)
    ).status_code == 200
    again = await authenticated_client.post(f"{BASE}/complete", json=body)
    assert again.status_code == 400


async def test_callback_is_public_and_hands_the_code_to_the_dashboard(client, google):
    resp = await client.get(f"{BASE}/callback", params={"code": "c&x", "state": "s"})

    assert resp.status_code == 307
    target = urlparse(resp.headers["location"])
    assert target.path == "/dashboard/settings/integrations"
    assert target.query == ""  # a query would reach server logs
    assert parse_qs(target.fragment) == {"ga4_code": ["c&x"], "ga4_state": ["s"]}
    google["exchange_code"].assert_not_awaited()


async def test_callback_reports_a_refusal(client):
    resp = await client.get(f"{BASE}/callback", params={"error": "access_denied"})
    assert resp.headers["location"].endswith("#ga4_error=denied")


async def test_access_not_granted_stores_nothing(
    authenticated_client, db_session, test_tenant, google
):
    google["exchange_code"].return_value = ga4.GA4Tokens("at", "rt", frozenset())
    resp = await _connect(authenticated_client)
    assert resp.status_code == 409
    assert await _stored(db_session, test_tenant) is None


async def test_a_property_the_account_cannot_read_is_refused(
    authenticated_client, db_session, test_tenant
):
    await _connect(authenticated_client)
    resp = await authenticated_client.put(
        f"{BASE}/property", json={"property_id": "999"}
    )
    assert resp.status_code == 409
    assert (await _stored(db_session, test_tenant)).property_id is None
    malformed = await authenticated_client.put(
        f"{BASE}/property", json={"property_id": "1/../2"}
    )
    assert malformed.status_code == 422


async def test_reconnecting_drops_a_property_the_new_account_cannot_read(
    authenticated_client, google
):
    await _connect(authenticated_client)
    await authenticated_client.put(f"{BASE}/property", json={"property_id": "111"})

    kept = await _connect(authenticated_client)
    assert kept.json()["data"]["property_id"] == "111"

    google["list_properties"].return_value = PROPERTIES[1:]
    dropped = await _connect(authenticated_client)
    assert dropped.json()["data"]["status"] == "pending_property"


async def test_not_set_up_on_this_server(authenticated_client, monkeypatch):
    monkeypatch.setattr(settings, "ga4_client_id", None)
    status = await authenticated_client.get(BASE)
    assert status.json()["data"]["configured"] is False
    assert (await authenticated_client.post(f"{BASE}/authorize")).status_code == 503


async def test_admins_only(authenticated_client, client, db_session, test_user):
    from sqlalchemy import update

    from app.models import User, UserRole

    await db_session.execute(
        update(User).where(User.id == test_user["id"]).values(role=UserRole.MANAGER)
    )
    await db_session.flush()
    db_session.expire_all()

    assert (await authenticated_client.get(BASE)).status_code == 403
    assert (await authenticated_client.post(f"{BASE}/authorize")).status_code == 403

    client.headers.pop("Authorization")
    assert (await client.get(BASE)).status_code == 401
