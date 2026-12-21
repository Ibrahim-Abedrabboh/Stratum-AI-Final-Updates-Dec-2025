"""GET /pacing/kpis/daily, called by frontend/src/api/pacing.ts (B-084).

The route did not exist. It reads the tenant's rolled-up daily KPI rows
(all-platform, or one platform) in the client's ApiResponse envelope.
"""

from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]

_URL = "/api/v1/pacing/kpis/daily"


def _today() -> date:
    return datetime.now(UTC).date()


async def _kpi(db, tenant_id, day, platform=None, campaign_id=None, spend=100.0):
    from app.models.pacing import DailyKPI

    db.add(
        DailyKPI(
            tenant_id=tenant_id,
            date=day,
            platform=platform,
            campaign_id=campaign_id,
            spend_cents=int(spend * 100),
            revenue_cents=int(spend * 300),
            impressions=1000,
            clicks=40,
            conversions=4,
            ctr=4.0,
            roas=3.0,
            cpa_cents=int(spend * 100 / 4),
            day_of_week=day.weekday(),
            is_weekend=day.weekday() >= 5,
        )
    )
    await db.flush()


def _params(start: date, end: date, **extra) -> dict:
    return {"startDate": start.isoformat(), "endDate": end.isoformat(), **extra}


async def test_returns_all_platform_rows_in_dollars(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    d1, d2 = _today() - timedelta(days=2), _today() - timedelta(days=1)
    await _kpi(db_session, test_tenant["id"], d2, spend=200.0)
    await _kpi(db_session, test_tenant["id"], d1, spend=100.0)
    await _kpi(db_session, test_tenant["id"], d1, platform="meta", spend=60.0)

    resp = await authenticated_client.get(_URL, params=_params(d1, d2))

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["success"] is True
    rows = body["data"]
    assert [r["date"] for r in rows] == [d1.isoformat(), d2.isoformat()]
    first = rows[0]
    assert first["platform"] is None
    assert first["spend"] == 100.0
    assert first["revenue"] == 300.0
    assert first["conversions"] == 4
    assert first["impressions"] == 1000
    assert first["clicks"] == 40
    assert first["roas"] == 3.0
    assert first["cpa"] == 25.0
    assert first["ctr"] == 4.0
    assert first["tenantId"] == test_tenant["id"]


async def test_platform_filter_returns_that_platform_only(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    day = _today() - timedelta(days=1)
    await _kpi(db_session, test_tenant["id"], day, spend=100.0)
    await _kpi(db_session, test_tenant["id"], day, platform="meta", spend=60.0)

    resp = await authenticated_client.get(
        _URL, params=_params(day, day, platform="meta")
    )

    rows = resp.json()["data"]
    assert len(rows) == 1
    assert rows[0]["platform"] == "meta"
    assert rows[0]["spend"] == 60.0


async def test_campaign_rows_are_not_mixed_into_rollups(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    day = _today() - timedelta(days=1)
    await _kpi(db_session, test_tenant["id"], day, spend=100.0)
    await _kpi(db_session, test_tenant["id"], day, campaign_id="cmp_1", spend=5.0)

    resp = await authenticated_client.get(_URL, params=_params(day, day))

    rows = resp.json()["data"]
    assert len(rows) == 1
    assert rows[0]["spend"] == 100.0


async def test_other_tenants_rows_are_not_returned(
    authenticated_client: AsyncClient, db_session, test_tenant
):
    from app.base_models import Tenant

    other = Tenant(name="Other Tenant", slug="pacing-kpis-iso", plan="professional")
    db_session.add(other)
    await db_session.flush()
    day = _today() - timedelta(days=1)
    await _kpi(db_session, other.id, day, spend=999.0)

    resp = await authenticated_client.get(_URL, params=_params(day, day))

    assert resp.status_code == 200
    assert resp.json()["data"] == []


async def test_end_before_start_is_422(authenticated_client: AsyncClient):
    day = _today()
    resp = await authenticated_client.get(
        _URL, params=_params(day, day - timedelta(days=1))
    )
    assert resp.status_code == 422


async def test_range_over_a_year_is_422(authenticated_client: AsyncClient):
    end = _today()
    resp = await authenticated_client.get(
        _URL, params=_params(end - timedelta(days=400), end)
    )
    assert resp.status_code == 422


async def test_requires_authentication(client: AsyncClient):
    day = _today()
    resp = await client.get(_URL, params=_params(day, day))
    assert resp.status_code in (401, 403)
