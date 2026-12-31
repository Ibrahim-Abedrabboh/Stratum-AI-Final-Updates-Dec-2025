"""Purchase counting in the Meta daily insights sync.

Meta reports one sale under several action types: ``omni_purchase`` groups
every channel, and the pixel type is the website part of it. A row must
therefore use one type, never their sum.
"""

from typing import Any

import pytest

from app.services.sync.meta_sync import MetaCampaignSyncService

pytestmark = pytest.mark.unit

OMNI = "omni_purchase"
PURCHASE = "purchase"
PIXEL = "offsite_conversion.fb_pixel_purchase"


def _raw(counts: dict[str, str], values: dict[str, str]) -> dict[str, Any]:
    """Build one daily insights row as the Graph API returns it."""
    return {
        "date_start": "2026-12-01",
        "spend": "100.00",
        "impressions": "1000",
        "clicks": "50",
        "actions": [{"action_type": t, "value": v} for t, v in counts.items()],
        "action_values": [{"action_type": t, "value": v} for t, v in values.items()],
    }


def _map(counts: dict[str, str], values: dict[str, str]):
    return MetaCampaignSyncService()._map_insight(_raw(counts, values))


def test_a_sale_reported_under_three_types_is_counted_once():
    row = _map(
        {PIXEL: "10", PURCHASE: "10", OMNI: "10"},
        {PIXEL: "500.00", PURCHASE: "500.00", OMNI: "500.00"},
    )

    assert row.conversions == 10
    assert row.revenue_cents == 50_000


def test_the_all_channel_total_wins_whatever_the_order():
    row = _map(
        {PIXEL: "39", OMNI: "42", PURCHASE: "40"},
        {OMNI: "5240.00", PURCHASE: "5000.00", PIXEL: "4890.00"},
    )

    assert row.conversions == 42
    assert row.revenue_cents == 524_000


@pytest.mark.parametrize(
    ("counts", "values", "expected"),
    [
        ({PURCHASE: "7", PIXEL: "5"}, {PURCHASE: "70", PIXEL: "50"}, (7, 7_000)),
        ({PIXEL: "5"}, {PIXEL: "50.25"}, (5, 5_025)),
        ({"link_click": "30"}, {}, (0, 0)),
    ],
    ids=["no-omni", "pixel-only", "no-purchases"],
)
def test_falls_back_to_the_next_type_that_is_present(counts, values, expected):
    row = _map(counts, values)

    assert (row.conversions, row.revenue_cents) == expected


def test_count_and_revenue_come_from_the_same_type():
    """Mixing types would divide one group's revenue by another's sales."""
    row = _map({OMNI: "3"}, {PIXEL: "90.00"})

    assert (row.conversions, row.revenue_cents) == (3, 0)


def test_row_without_action_lists_has_no_purchases():
    row = MetaCampaignSyncService()._map_insight(
        {"date_start": "2026-12-01", "spend": "12.34"}
    )

    assert (row.spend_cents, row.conversions, row.revenue_cents) == (1_234, 0, 0)


def test_null_action_lists_have_no_purchases():
    row = MetaCampaignSyncService()._map_insight(
        {"date_start": "2026-12-01", "actions": None, "action_values": None}
    )

    assert (row.conversions, row.revenue_cents) == (0, 0)


def test_a_zero_all_channel_total_is_kept():
    row = _map({OMNI: "0", PIXEL: "0"}, {OMNI: "0", PIXEL: "0"})

    assert (row.conversions, row.revenue_cents) == (0, 0)
