"""Asset fatigue heuristic shared by the API and the nightly task."""

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app.services.asset_fatigue import FATIGUED_THRESHOLD, asset_fatigue_score

NOW = datetime(2026, 12, 17, tzinfo=UTC)


def _asset(**kw):
    base = dict(times_used=0, first_used_at=None, impressions=0, ctr=None)
    base.update(kw)
    return SimpleNamespace(**base)


def test_unused_asset_has_no_fatigue():
    assert asset_fatigue_score(_asset(), now=NOW) == 0.0


def test_each_factor_is_capped():
    worn = _asset(
        times_used=50,
        first_used_at=NOW - timedelta(days=400),
        impressions=10_000_000,
        ctr=0.1,
    )
    # 30 (uses, capped) + 30 (age, capped) + 20 (impressions, capped) + 19 (CTR)
    assert asset_fatigue_score(worn, now=NOW) == pytest.approx(99.0)


def test_known_case():
    asset = _asset(
        times_used=10,
        first_used_at=NOW - timedelta(days=60),
        impressions=200_000,
        ctr=0.5,
    )
    # 30 (uses) + 30 (age) + 10 (impressions) + 15 (CTR)
    assert asset_fatigue_score(asset, now=NOW) == pytest.approx(85.0)


def test_threshold_matches_fatigued_listing_default():
    assert FATIGUED_THRESHOLD == 70.0
