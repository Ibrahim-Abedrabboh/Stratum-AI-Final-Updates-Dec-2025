"""POST /predictions/refresh queues real work, not the placeholder predictor.

B-052: the endpoint queued run_live_predictions, which constructed
ROASOptimizer with an argument it does not take, swallowed the TypeError and
reported success with zero predictions. The refresh now queues the ROAS
anomaly alerts, and run_live_predictions is disabled.
"""

from unittest.mock import MagicMock, patch

import pytest

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


async def test_refresh_queues_roas_alerts(authenticated_client):
    from app.api.v1.endpoints import predictions as mod
    from app.workers.tasks import ml

    with (
        patch.object(
            mod.generate_roas_alerts, "delay", return_value=MagicMock(id="t-1")
        ) as alerts,
        patch.object(ml.run_live_predictions, "delay") as placeholder,
    ):
        resp = await authenticated_client.post("/api/v1/predictions/refresh")

    assert resp.status_code == 200, resp.text
    alerts.assert_called_once()
    placeholder.assert_not_called()
    assert resp.json()["data"]["task_id"] == "t-1"
