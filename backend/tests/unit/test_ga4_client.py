"""Google Analytics 4 client: what counts as measured, and safe failures."""

import json
from datetime import date

import httpx
import pytest
import respx

from app.core.config import settings
from app.services.ga4 import client as ga4

pytestmark = [pytest.mark.unit, pytest.mark.asyncio]

DAY = date(2026, 12, 1)
REPORT = f"{ga4.DATA_URL}/properties/123:runReport"


@pytest.fixture(autouse=True)
def _setup(monkeypatch):
    async def no_wait(_seconds):
        return None

    monkeypatch.setattr(ga4.asyncio, "sleep", no_wait)
    monkeypatch.setattr(settings, "ga4_client_id", "client-id")
    monkeypatch.setattr(settings, "ga4_client_secret", "client-secret")


def _row(source, revenue="0", purchases="0", medium="cpc"):
    return {
        "dimensionValues": [{"value": source}, {"value": medium}],
        "metricValues": [{"value": "9"}, {"value": revenue}, {"value": purchases}],
    }


def _report(*rows, count=None, **metadata):
    return httpx.Response(
        200,
        json={
            "rows": list(rows),
            "rowCount": count if count is not None else len(rows),
            "metadata": metadata,
        },
    )


@pytest.mark.parametrize(
    ("source", "platform"),
    [
        ("facebook", "meta"),
        ("m.facebook.com", "meta"),
        ("IG", "meta"),
        ("google", "google"),
        ("tiktok_ads", "tiktok"),
        ("snapchat", "snapchat"),
        ("bing", None),
        ("(direct)", None),
        ("", None),
        # Whole words only: these contain "ig", "snap" and "meta".
        ("digital-agency", None),
        ("snapdeal", None),
        ("metacritic", None),
    ],
)
async def test_platform_for_source(source, platform):
    assert ga4.platform_for_source(source) == platform


@respx.mock
async def test_totals_are_summed_per_platform_in_the_asked_currency():
    route = respx.post(REPORT).mock(
        return_value=_report(
            _row("facebook", "100.50", "2"),
            _row("instagram", "49.50", "1", "paid_social"),
            _row("google", "0", "0"),
            _row("newsletter", "999", "9"),
        )
    )

    totals = await ga4.paid_totals("at", "123", DAY, "AED")

    assert totals["meta"] == ga4.PlatformTotals(150.0, 3)
    # Seen, with no sales: a measured zero, unlike a platform GA4 cannot see.
    assert totals["google"] == ga4.PlatformTotals(0.0, 0)
    assert "tiktok" not in totals
    body = json.loads(route.calls.last.request.content)
    assert body["currencyCode"] == "AED"
    assert body["dateRanges"] == [{"startDate": "2026-12-01", "endDate": "2026-12-01"}]


@respx.mock
async def test_every_page_is_read():
    respx.post(REPORT).mock(
        side_effect=[
            _report(_row("facebook", "10", "1"), count=2),
            _report(_row("fb", "5", "1"), count=2),
        ]
    )

    totals = await ga4.paid_totals("at", "123", DAY, "USD")

    assert totals["meta"] == ga4.PlatformTotals(15.0, 2)


@respx.mock
async def test_a_report_with_merged_rows_is_refused():
    respx.post(REPORT).mock(
        return_value=_report(_row("facebook", "10", "1"), dataLossFromOtherRow=True)
    )

    with pytest.raises(ga4.GA4Error, match="report_incomplete"):
        await ga4.paid_totals("at", "123", DAY, "USD")


@respx.mock
async def test_outages_are_retried():
    route = respx.post(REPORT).mock(
        side_effect=[httpx.Response(503), httpx.ConnectError("x"), _report()]
    )

    assert await ga4.paid_totals("at", "123", DAY, "USD") == {}
    assert route.call_count == 3


@respx.mock
@pytest.mark.parametrize(
    ("response", "code", "reconnect"),
    [
        (httpx.Response(403, json={"error": {}}), "property_not_accessible", True),
        (
            httpx.Response(
                403, json={"error": {"details": [{"reason": "SERVICE_DISABLED"}]}}
            ),
            "google_error",
            False,
        ),
        (httpx.Response(429), "google_rate_limited", False),
        (httpx.Response(500, text="<html>"), "google_error", False),
        (httpx.Response(200, text="<html>"), "google_error", False),
    ],
)
async def test_report_failures(response, code, reconnect):
    respx.post(REPORT).mock(return_value=response)

    with pytest.raises(ga4.GA4Error) as failure:
        await ga4.paid_totals("at", "123", DAY, "USD")

    assert failure.value.code == code
    assert isinstance(failure.value, ga4.GA4AccessError) is reconnect


@respx.mock
@pytest.mark.parametrize(
    ("status", "error", "reconnect"),
    [
        (400, "invalid_grant", True),
        # Our own misconfiguration must not tell every customer to reconnect.
        (401, "invalid_client", False),
    ],
)
async def test_refresh_failures(status, error, reconnect):
    respx.post(ga4.TOKEN_URL).mock(
        return_value=httpx.Response(status, json={"error": error})
    )

    with pytest.raises(ga4.GA4Error) as failure:
        await ga4.access_token_from("rt")

    assert isinstance(failure.value, ga4.GA4AccessError) is reconnect


@respx.mock
async def test_properties_are_listed_across_pages():
    respx.get(f"{ga4.ADMIN_URL}/accountSummaries").mock(
        side_effect=[
            httpx.Response(
                200,
                json={
                    "accountSummaries": [
                        {
                            "displayName": "Shop",
                            "propertySummaries": [
                                {"property": "properties/1", "displayName": "Web"}
                            ],
                        },
                        {"displayName": "Empty"},
                    ],
                    "nextPageToken": "p2",
                },
            ),
            httpx.Response(200, json={}),
        ]
    )

    assert await ga4.list_properties("at") == [
        {"id": "1", "name": "Web", "account": "Shop"}
    ]


async def test_consent_page_asks_for_read_only_access():
    url = httpx.URL(ga4.authorization_url("st", "https://api.example/cb"))

    assert url.params["scope"] == ga4.SCOPE
    assert url.params["access_type"] == "offline"
    assert "include_granted_scopes" not in url.params
