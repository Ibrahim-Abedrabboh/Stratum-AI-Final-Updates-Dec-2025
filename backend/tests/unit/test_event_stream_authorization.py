# =============================================================================
# Stratum AI - Event stream authorization unit tests
# =============================================================================
"""``GET /api/v1/events/stream`` must stop when the caller loses access.

It used to be authorized only by the middleware, when it opened, so a stream
opened before a sign-out or removal kept receiving tenant events.
"""

import time
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
import redis.asyncio
from fastapi import HTTPException
from starlette.requests import Request

import app.auth.ws as ws_auth
from app.auth.ws import WS_CLOSE_TRY_AGAIN, WSAuthError, WSIdentity

pytestmark = pytest.mark.unit


@pytest.fixture
def stream(monkeypatch):
    """The endpoint with scripted authorization results and a fake Redis."""
    import app.main as main

    message = {"type": "message", "data": b"tenant data"}
    pubsub = SimpleNamespace(
        subscribe=AsyncMock(),
        unsubscribe=AsyncMock(),
        get_message=AsyncMock(return_value=message),
    )
    client = SimpleNamespace(pubsub=lambda: pubsub, close=AsyncMock())
    monkeypatch.setattr(redis.asyncio, "from_url", Mock(return_value=client))
    monkeypatch.setattr(ws_auth, "WS_RECHECK_SECONDS", 0.01)

    authorize = AsyncMock()
    monkeypatch.setattr(main, "authorize_ws_token", authorize)
    monkeypatch.setattr(ws_auth, "authorize_ws_token", authorize)

    endpoint = next(
        route.endpoint
        for route in main.app.routes
        if getattr(route, "path", None) == "/api/v1/events/stream"
    )

    async def receive():
        return {"type": "http.request"}

    request = Request(
        {
            "type": "http",
            "method": "GET",
            "path": "/api/v1/events/stream",
            "headers": [(b"authorization", b"Bearer the-token")],
            "query_string": b"",
            "state": {"tenant_id": 7},
        },
        receive,
    )
    request.is_disconnected = AsyncMock(return_value=False)
    return SimpleNamespace(
        authorize=authorize,
        pubsub=pubsub,
        client=client,
        open=lambda: endpoint(request),
    )


def _identity(expires_in: float = 300) -> WSIdentity:
    return WSIdentity(user_id=9, tenant_id=7, expires_at=time.time() + expires_in)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error, status_code",
    [
        (WSAuthError("Account is not active"), 401),
        (WSAuthError("unavailable", WS_CLOSE_TRY_AGAIN), 503),
    ],
)
async def test_unauthorized_caller_cannot_open_the_stream(stream, error, status_code):
    stream.authorize.side_effect = error
    with pytest.raises(HTTPException) as exc:
        await stream.open()
    assert exc.value.status_code == status_code
    stream.pubsub.subscribe.assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "error", [WSAuthError("Session has ended"), ZeroDivisionError("unexpected")]
)
async def test_open_stream_ends_when_access_ends(stream, error):
    """Two passing checks after opening, then a failing one."""
    stream.authorize.side_effect = [_identity(), _identity(), _identity(), error]
    response = await stream.open()
    events = [event["event"] async for event in response.body_iterator]

    assert events == ["update", "heartbeat"] * 3, "nothing may follow the failed check"
    assert stream.authorize.await_args.args == ("the-token", 7)
    stream.pubsub.subscribe.assert_awaited_once_with("events:tenant:7")
    stream.pubsub.unsubscribe.assert_awaited_once()
    stream.client.close.assert_awaited_once()
