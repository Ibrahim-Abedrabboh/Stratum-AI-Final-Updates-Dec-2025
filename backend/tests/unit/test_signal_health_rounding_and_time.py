"""B-030: future or naive timestamps never make data look fresh or crash."""

from datetime import UTC, datetime, timedelta

import pytest

from app.stratum.core.signal_health import SignalHealthCalculator


def test_future_timestamp_is_not_fresh():
    calc = SignalHealthCalculator()
    issues: list[str] = []
    score = calc._calculate_freshness_component(
        datetime.now(UTC) + timedelta(days=30), issues
    )
    assert score == 0.0
    assert any("future" in i.lower() for i in issues)


def test_small_clock_skew_is_tolerated():
    calc = SignalHealthCalculator()
    score = calc._calculate_freshness_component(
        datetime.now(UTC) + timedelta(minutes=2), []
    )
    assert score == 100.0


def test_naive_timestamp_is_treated_as_utc_not_a_crash():
    calc = SignalHealthCalculator()
    naive = datetime.now(UTC).replace(tzinfo=None) - timedelta(minutes=10)
    assert calc._calculate_freshness_component(naive, []) == 100.0
