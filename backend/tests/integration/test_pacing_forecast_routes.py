"""Forecast read routes used by frontend/src/api/pacing.ts (B-079).

GET /pacing/forecast, GET /pacing/targets/{id}/forecast and
POST /pacing/targets/{id}/forecast/generate did not exist.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_BASE = "/api/v1/pacing"


def _today():
    """Evaluated per use: a module-level date goes stale when a run crosses
    midnight UTC between collection and execution."""
    return datetime.now(UTC).date()


async def _seed_forecast(db, tenant_id, platform=None, days=30):
    from app.models.pacing import Forecast, TargetMetric

    for i in range(days):
        db.add(
            Forecast(
                tenant_id=tenant_id,
                forecast_date=_today(),
                forecast_for_date=_today() + timedelta(days=i),
                forecast_type="daily",
                platform=platform,
                metric_type=TargetMetric.SPEND,
                forecasted_value=100.0 + i,
                confidence_lower=90.0,
                confidence_upper=110.0 + i,
                confidence_level=0.9,
                model_type="ewma_dow",
            )
        )
    await db.flush()


async def _seed_history(db, tenant_id, days=30):
    import uuid

    from app.models import Campaign, CampaignMetric

    campaign = Campaign(
        tenant_id=tenant_id,
        platform="meta",
        external_id=uuid.uuid4().hex,
        account_id="act_1",
        name="Hist",
        status="active",
    )
    db.add(campaign)
    await db.flush()
    for back in range(1, days + 1):
        db.add(
            CampaignMetric(
                tenant_id=tenant_id,
                campaign_id=campaign.id,
                date=_today() - timedelta(days=back),
                impressions=1000,
                clicks=50,
                conversions=5,
                spend_cents=(100 + back % 7 * 10) * 100,
                revenue_cents=(100 + back % 7 * 10) * 250,
            )
        )
    await db.flush()


async def _target(client: AsyncClient, **overrides) -> str:
    payload = {
        "name": "Spend",
        "metric_type": "spend",
        "target_value": 10000.0,
        "period_type": "monthly",
        "period_start": date(2026, 1, 1).isoformat(),
        "period_end": date(2026, 1, 31).isoformat(),
        "platform": "meta",
    }
    payload.update(overrides)
    resp = await client.post(_BASE + "/targets", json=payload)
    assert resp.status_code == 200, resp.text
    return resp.json()["target"]["id"]


def _assert_forecast_shape(data, metric="spend", horizon=7):
    assert data["metricType"] == metric
    assert data["forecastDate"] == _today().isoformat()
    assert data["horizon"] == horizon
    assert len(data["predictions"]) == horizon
    first = data["predictions"][0]
    assert set(first) == {
        "date",
        "predicted",
        "lowerBound",
        "upperBound",
        "confidencePct",
    }
    assert data["modelType"] == "ewma_dow"
    assert data["confidenceLevel"] == 0.9


async def test_metric_forecast_returns_stored_forecast(
    authenticated_client, db_session, test_tenant
):
    await _seed_forecast(db_session, test_tenant["id"])
    resp = await authenticated_client.get(
        _BASE + "/forecast", params={"metricType": "spend", "horizon": 7}
    )
    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["success"] is True
    _assert_forecast_shape(body["data"])
    assert body["data"]["platform"] is None


async def test_metric_forecast_404_when_none_stored(authenticated_client):
    resp = await authenticated_client.get(
        _BASE + "/forecast", params={"metricType": "revenue"}
    )
    assert resp.status_code == 404


async def test_target_forecast_uses_target_scope(
    authenticated_client, db_session, test_tenant
):
    await _seed_forecast(db_session, test_tenant["id"], platform="meta")
    target_id = await _target(authenticated_client)
    resp = await authenticated_client.get(
        f"{_BASE}/targets/{target_id}/forecast", params={"horizon": 7}
    )
    assert resp.status_code == 200, resp.text
    data = resp.json()["data"]
    _assert_forecast_shape(data)
    assert data["platform"] == "meta"
    assert data["targetId"] == target_id


async def test_campaign_scoped_target_has_no_forecast(authenticated_client):
    target_id = await _target(authenticated_client, campaign_id="cmp_1")
    resp = await authenticated_client.get(f"{_BASE}/targets/{target_id}/forecast")
    assert resp.status_code == 422
    assert "campaign" in resp.json()["detail"].lower()


async def test_generate_forecast_computes_and_stores(
    authenticated_client, db_session, test_tenant
):
    await _seed_history(db_session, test_tenant["id"])
    target_id = await _target(authenticated_client)
    resp = await authenticated_client.post(
        f"{_BASE}/targets/{target_id}/forecast/generate", json={"horizon": 14}
    )
    assert resp.status_code == 200, resp.text
    _assert_forecast_shape(resp.json()["data"], horizon=14)

    again = await authenticated_client.get(f"{_BASE}/targets/{target_id}/forecast")
    assert again.status_code == 200, again.text


async def test_generate_forecast_with_thin_history_is_422(authenticated_client):
    target_id = await _target(authenticated_client)
    resp = await authenticated_client.post(
        f"{_BASE}/targets/{target_id}/forecast/generate", json={}
    )
    assert resp.status_code == 422
    assert "insufficient" in resp.json()["detail"].lower()


@pytest.mark.parametrize("role", ["viewer", "analyst"])
async def test_generate_forecast_requires_manager_role(
    client, authenticated_client, db_session, test_tenant, role
):
    """Review follow-up: generating rebuilds the tenant's KPI history and
    replaces its forecast, so read-only roles may not trigger it."""
    from tests.integration.test_autopilot_rbac import _headers_for_role

    target_id = await _target(authenticated_client)
    headers = await _headers_for_role(db_session, test_tenant["id"], role)
    resp = await client.post(
        f"{_BASE}/targets/{target_id}/forecast/generate", json={}, headers=headers
    )
    assert resp.status_code == 403


async def test_forecast_reports_accuracy_from_measured_days(
    authenticated_client, db_session, test_tenant
):
    """accuracy = 100 - mean absolute percentage error over measured days."""
    from app.models.pacing import Forecast, TargetMetric

    await _seed_forecast(db_session, test_tenant["id"])
    for days_back, mape in ((2, 10.0), (3, 20.0)):
        db_session.add(
            Forecast(
                tenant_id=test_tenant["id"],
                forecast_date=_today() - timedelta(days=10),
                forecast_for_date=_today() - timedelta(days=days_back),
                forecast_type="daily",
                metric_type=TargetMetric.SPEND,
                forecasted_value=100.0,
                actual_value=100.0,
                error=0.0,
                error_pct=mape,
                mape=mape,
                model_type="ewma_dow",
            )
        )
    await db_session.flush()

    resp = await authenticated_client.get(
        _BASE + "/forecast", params={"metricType": "spend", "horizon": 7}
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["data"]["accuracy"] == pytest.approx(85.0)


async def test_forecast_accuracy_is_null_without_measured_days(
    authenticated_client, db_session, test_tenant
):
    await _seed_forecast(db_session, test_tenant["id"])
    resp = await authenticated_client.get(
        _BASE + "/forecast", params={"metricType": "spend", "horizon": 7}
    )
    assert resp.status_code == 200, resp.text
    assert resp.json()["data"]["accuracy"] is None
