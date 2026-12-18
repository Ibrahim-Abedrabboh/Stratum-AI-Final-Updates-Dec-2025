"""ROAS alerts are stored for GET /predictions/alerts (B-079).

generate_roas_alerts only published events, so the endpoint never found a
stored "roas_alerts" row and recomputed threshold alerts on every request.
The task now stores threshold and anomaly alerts in the widget's shape; the
endpoint serves them while fresh and recomputes when they are stale.
"""

from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.workers.tasks import ml as ml_mod
from tests.integration.test_roas_alerts_task import campaign_env  # noqa: F401

pytestmark = pytest.mark.integration

# Same shape as test_roas_alerts_task: a stable ~2.0 ROAS baseline with
# small spread, then a collapse today.
FLAT_THEN_LOW = [
    {"spend": 100.0, "revenue": 200.0 + ((i % 5) - 2) * 6, "conversions": 10}
    for i in range(14)
] + [{"spend": 100.0, "revenue": 20.0, "conversions": 1}]


@pytest.fixture(autouse=True)
def _cleanup_predictions(sync_engine):
    yield
    with Session(sync_engine) as s:
        s.execute(
            text("DELETE FROM ml_predictions WHERE prediction_type = 'roas_alerts'")
        )
        s.commit()


def _stored(sync_engine, tenant_id):
    with Session(sync_engine) as s:
        return s.execute(
            text(
                "SELECT prediction_result, expires_at, created_at FROM ml_predictions "
                "WHERE tenant_id = :t AND prediction_type = 'roas_alerts'"
            ),
            {"t": tenant_id},
        ).all()


def _set_campaign_roas(sync_engine, campaign_id, roas):
    with Session(sync_engine) as s:
        s.execute(
            text("UPDATE campaigns SET roas = :r WHERE id = :c"),
            {"r": roas, "c": campaign_id},
        )
        s.commit()


def test_task_stores_threshold_and_anomaly_alerts(sync_engine, campaign_env):
    tid = campaign_env["tenant_id"]
    cid = campaign_env["add_campaign"](FLAT_THEN_LOW)
    _set_campaign_roas(sync_engine, cid, 0.4)

    with patch.object(ml_mod, "publish_event"):
        ml_mod.generate_roas_alerts.apply(kwargs={"tenant_id": tid}).get()

    rows = _stored(sync_engine, tid)
    assert len(rows) == 1
    result, expires_at, created_at = rows[0]
    alerts = result["alerts"]
    types = {a["type"] for a in alerts}
    assert "low_roas" in types
    assert any(t.endswith("_anomaly") for t in types)
    for alert in alerts:
        assert set(alert) >= {
            "campaign_id",
            "campaign_name",
            "type",
            "severity",
            "message",
            "recommendation",
        }
    assert expires_at > created_at


def test_task_removes_expired_alert_rows(sync_engine, campaign_env):
    tid = campaign_env["tenant_id"]
    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO ml_predictions (tenant_id, prediction_type, model_type, "
                "model_version, input_hash, prediction_value, prediction_result, "
                "created_at, predicted_at, expires_at) VALUES (:t, 'roas_alerts', "
                "'old', '1', repeat('0', 64), 0, '{\"alerts\": []}', :c, :c, :e)"
            ),
            {
                "t": tid,
                "c": datetime.now(UTC) - timedelta(days=3),
                "e": datetime.now(UTC) - timedelta(days=2),
            },
        )
        s.commit()

    with patch.object(ml_mod, "publish_event"):
        ml_mod.generate_roas_alerts.apply(kwargs={"tenant_id": tid}).get()

    rows = _stored(sync_engine, tid)
    assert len(rows) == 1
    assert rows[0][1] > datetime.now(UTC)
