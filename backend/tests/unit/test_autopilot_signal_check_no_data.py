"""B-082: the insights autopilot check blocks when signal health is unknown.

check_signal_health_for_autopilot only blocked on "degraded" and
"critical", so a tenant with no signal-health rows ("no_data") or an
unrecognised status read as not blocked. Missing or stale signal data
must be treated as blocked.
"""

from datetime import date
from unittest.mock import AsyncMock, patch

import pytest

from app.api.v1.endpoints.insights import check_signal_health_for_autopilot


async def _check(status: str | None):
    payload = {} if status is None else {"status": status}
    with patch("app.api.v1.endpoints.insights.SignalHealthService") as svc:
        svc.return_value.get_signal_health = AsyncMock(return_value=payload)
        return await check_signal_health_for_autopilot(None, 1, date(2026, 12, 17))


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["no_data", "unknown", "something_new", None])
async def test_unknown_or_missing_status_blocks(status):
    result = await _check(status)
    assert result["blocked"] is True
    assert result["reason"]


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["degraded", "critical"])
async def test_bad_status_still_blocks(status):
    assert (await _check(status))["blocked"] is True


@pytest.mark.asyncio
@pytest.mark.parametrize("status", ["ok", "risk"])
async def test_measured_ok_or_risk_is_not_blocked(status):
    result = await _check(status)
    assert result["blocked"] is False
    assert result["reason"] is None
