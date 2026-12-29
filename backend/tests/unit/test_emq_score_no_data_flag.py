# =============================================================================
# Stratum AI - EMQ score endpoint: placeholder scores are marked
# =============================================================================
"""
With no signal data EmqService returns a display-only score of 75 marked
``noData``. The score endpoint must pass that marker on, or the dashboard
shows the placeholder as the customer's own measurement.
"""

from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.api.v1.endpoints import emq_v2
from app.services.emq_service import EmqService

pytestmark = pytest.mark.unit


async def _score(service_data):
    request = SimpleNamespace(state=SimpleNamespace(tenant_id=7, is_superadmin=False))
    with patch.object(
        EmqService, "get_emq_score", new=AsyncMock(return_value=service_data)
    ):
        response = await emq_v2.get_emq_score(
            request=request, tenant_id=7, date=None, db=AsyncMock()
        )
    return response.data


@pytest.mark.asyncio
async def test_placeholder_score_is_marked_no_data():
    placeholder = EmqService(AsyncMock())._get_default_emq_response()
    assert (await _score(placeholder)).noData is True


@pytest.mark.asyncio
async def test_measured_score_is_not_marked():
    measured = EmqService(AsyncMock())._get_default_emq_response()
    del measured["noData"]
    assert (await _score(measured)).noData is False
