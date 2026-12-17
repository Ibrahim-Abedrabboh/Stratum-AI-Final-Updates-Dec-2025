"""B-029: the reported score never rounds up across a gate line.
B-030: future or naive timestamps never make data look fresh or crash."""

from datetime import UTC, datetime, timedelta

import pytest

from app.stratum.core.signal_health import SignalHealthCalculator


def test_score_just_below_70_is_not_reported_as_70():
    calc = SignalHealthCalculator()
    last = datetime.now(UTC) - timedelta(hours=40)
    # Reproduction from the audit: true score ~69.95 used to report 70.0.
    h = calc.calculate(emq_scores=[8.0295], last_data_received=last)
    assert h.overall_score < 70.0
    assert h.status != "healthy"


@pytest.mark.parametrize("emq", [x / 1000 for x in range(7900, 8100, 7)])
def test_reported_score_never_exceeds_true_score(emq):
    calc = SignalHealthCalculator()
    last = datetime.now(UTC) - timedelta(hours=40)
    h = calc.calculate(emq_scores=[emq], last_data_received=last)
    # The status is computed from the true score; the displayed score must
    # never sit on the passing side of a line the true score did not reach.
    if h.overall_score >= 70.0:
        assert h.status == "healthy"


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
