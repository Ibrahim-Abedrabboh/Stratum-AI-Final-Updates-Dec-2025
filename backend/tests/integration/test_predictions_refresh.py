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


async def test_alerts_endpoint_serves_fresh_stored_alerts(
    authenticated_client, db_session, test_tenant
):
    """B-079: a fresh stored roas_alerts row is served as-is."""
    from datetime import UTC, datetime, timedelta

    from app.base_models import MLPrediction

    stored = {
        "alerts": [
            {
                "campaign_id": 1,
                "campaign_name": "Stored",
                "type": "roas_anomaly",
                "severity": "high",
                "message": "m",
                "recommendation": "r",
            }
        ]
    }
    db_session.add(
        MLPrediction(
            tenant_id=test_tenant["id"],
            prediction_type="roas_alerts",
            model_type="roas_alerts",
            model_version="1",
            input_hash="0" * 64,
            prediction_value=1.0,
            prediction_result=stored,
            predicted_at=datetime.now(UTC),
            expires_at=datetime.now(UTC) + timedelta(days=1),
        )
    )
    await db_session.flush()

    resp = await authenticated_client.get("/api/v1/predictions/alerts")
    assert resp.status_code == 200, resp.text
    assert resp.json()["data"]["alerts"][0]["campaign_name"] == "Stored"


async def test_alerts_endpoint_ignores_stale_stored_alerts(
    authenticated_client, db_session, test_tenant
):
    """A stored row older than the freshness window is not served."""
    from datetime import UTC, datetime, timedelta

    from app.base_models import MLPrediction

    db_session.add(
        MLPrediction(
            tenant_id=test_tenant["id"],
            prediction_type="roas_alerts",
            model_type="roas_alerts",
            model_version="1",
            input_hash="0" * 64,
            prediction_value=1.0,
            prediction_result={"alerts": [{"campaign_name": "Stale"}]},
            created_at=datetime.now(UTC) - timedelta(hours=6),
            predicted_at=datetime.now(UTC) - timedelta(hours=6),
            expires_at=datetime.now(UTC) + timedelta(hours=18),
        )
    )
    await db_session.flush()

    resp = await authenticated_client.get("/api/v1/predictions/alerts")
    assert resp.status_code == 200, resp.text
    names = [a.get("campaign_name") for a in resp.json()["data"]["alerts"]]
    assert "Stale" not in names
