# =============================================================================
# Stratum AI - WebSocket authorization unit tests
# =============================================================================
"""The real ``/ws`` endpoint with Redis and the database faked.

``/ws`` used to check only the token's signature and type, once. A signed-out
or removed user could open a socket with an old token, and an open socket was
never checked again. The database rules are covered in
``tests/integration/test_ws_authorization.py``.
"""

import string
import time
from contextlib import asynccontextmanager
from datetime import timedelta
from types import SimpleNamespace

import pytest
from redis.exceptions import ConnectionError as RedisConnectionError
from starlette.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

import app.auth.ws as ws_auth
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
)
from app.core.websocket import ws_manager
from app.models import UserRole

pytestmark = pytest.mark.unit


@pytest.fixture
def backend(monkeypatch):
    """Mutable stand-in for Redis and the users table."""
    state = SimpleNamespace(
        revoked=False,
        error=None,
        user=SimpleNamespace(tenant_id=7, role=UserRole.ADMIN),
    )

    async def is_token_blacklisted(payload, token):
        if state.error:
            raise state.error
        return state.revoked

    class _Session:
        async def execute(self, statement):
            return SimpleNamespace(one_or_none=lambda: state.user)

    @asynccontextmanager
    async def session_context():
        yield _Session()

    async def scope_to_user(db, user_id):
        return None

    async def membership_tenant_ids(db, user_id):
        return []

    monkeypatch.setattr(ws_auth, "is_token_blacklisted", is_token_blacklisted)
    monkeypatch.setattr(ws_auth, "async_session_context", session_context)
    monkeypatch.setattr(ws_auth, "scope_to_user", scope_to_user)
    monkeypatch.setattr(ws_auth, "membership_tenant_ids", membership_tenant_ids)
    return state


@pytest.fixture
def ws_client():
    from app.main import app

    # Not entered as a context manager: the app lifespan needs real services.
    return TestClient(app)


def _token(expires: timedelta = timedelta(minutes=5)) -> str:
    return create_access_token(
        9, expires_delta=expires, additional_claims={"tenant_id": 7, "role": "admin"}
    )


def _connect(client: TestClient, token: str):
    return client.websocket_connect("/ws", subprotocols=[f"bearer.{token}"])


def _refused(client: TestClient, token: str) -> int:
    with pytest.raises(WebSocketDisconnect) as exc:
        with _connect(client, token):
            pass
    return exc.value.code


def test_valid_token_connects_to_its_tenant(ws_client, backend):
    with _connect(ws_client, _token()):
        [client] = ws_manager._connections.values()
        assert (client.user_id, client.tenant_id) == (9, 7)


def test_revoked_token_is_refused(ws_client, backend):
    backend.revoked = True
    assert _refused(ws_client, _token()) == 4001


def test_removed_or_inactive_user_is_refused(ws_client, backend):
    backend.user = None
    assert _refused(ws_client, _token()) == 4001


def test_refresh_token_is_refused(ws_client, backend):
    assert _refused(ws_client, create_refresh_token(9)) == 4001


def test_expired_token_is_refused(ws_client, backend):
    assert _refused(ws_client, _token(timedelta(seconds=-1))) == 4001


@pytest.mark.parametrize(
    "error", [RedisConnectionError("down"), ConnectionError("down"), TimeoutError()]
)
def test_unverifiable_token_is_refused_as_retryable(ws_client, backend, error):
    backend.error = error
    assert _refused(ws_client, _token()) == 1013


@pytest.mark.parametrize(
    ("change", "code"),
    [
        ({"revoked": True}, 4001),
        ({"user": None}, 4001),
        ({"error": RedisConnectionError("down")}, 1013),
        # Not an error the check expects: the socket must still close.
        ({"error": ZeroDivisionError()}, 1013),
    ],
)
def test_open_socket_closes_when_access_ends(
    ws_client, backend, monkeypatch, change, code
):
    monkeypatch.setattr(ws_auth, "WS_RECHECK_SECONDS", 0.05)
    with _connect(ws_client, _token()) as socket:
        time.sleep(0.2)
        assert ws_manager._connections, "a valid socket must survive rechecks"
        for name, value in change.items():
            setattr(backend, name, value)
        with pytest.raises(WebSocketDisconnect) as exc:
            socket.receive_text()
        assert exc.value.code == code
        assert not ws_manager._connections


def test_open_socket_closes_when_token_expires(ws_client, backend):
    """Uses the real recheck interval: expiry must not wait for it."""
    started = time.monotonic()
    with _connect(ws_client, _token(timedelta(seconds=2))) as socket:
        with pytest.raises(WebSocketDisconnect) as exc:
            socket.receive_text()
    assert exc.value.code == 4001
    assert time.monotonic() - started < 10


def test_altered_copy_of_a_token_does_not_verify():
    """The blacklist is keyed on token text, so only one text may verify."""
    token = _token()
    assert decode_token(token) is not None

    alphabet = string.ascii_letters + string.digits + "-_"
    altered = [token[:-1] + char for char in alphabet if char != token[-1]]
    altered += [token + "=", token + "==", token + "!", token[:-3] + "!" + token[-3:]]
    assert [copy for copy in altered if decode_token(copy) is not None] == []
