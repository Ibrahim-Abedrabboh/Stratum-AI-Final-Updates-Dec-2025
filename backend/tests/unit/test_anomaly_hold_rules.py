"""What is unusual enough to hold automation, and what a budget change explains."""

import pytest

from app.quality.metric_history import budget_factor
from app.stratum.core.signal_health import SignalHealthCalculator

pytestmark = pytest.mark.unit


def _days(level, count=14):
    """Very steady spend, so even a small move has a large z-score."""
    return [{"spend": level + day % 2} for day in range(count)]


def _held(spend, history, expected=None):
    return SignalHealthCalculator().find_anomalies({"spend": spend}, history, expected)


@pytest.mark.parametrize(
    ("spend", "held"), [(120, False), (80, False), (140, True), (60, True)]
)
def test_a_change_must_be_large_as_well_as_unusual(spend, held):
    assert bool(_held(spend, _days(100))) is held


def test_a_large_change_in_noisy_results_is_ordinary():
    noisy = [{"spend": 40 + 40 * (day % 4)} for day in range(16)]
    assert _held(170, noisy) == []


@pytest.mark.parametrize(("spend", "held"), [(170, False), (190, True)])
def test_holding_takes_more_than_four_standard_deviations(spend, held):
    """Average 100, standard deviation 20: 170 is 3.5 away, 190 is 4.5."""
    history = [{"spend": 80 + 40 * (day % 2)} for day in range(14)]
    assert bool(_held(spend, history)) is held


def test_the_reason_says_how_far_from_average():
    (reason,) = _held(201, _days(100))
    assert "spend" in reason
    assert "100% above average" in reason


@pytest.mark.parametrize(
    ("spend", "held"),
    [
        (150, False),  # as expected after a +50% change
        (102, False),  # spend did not follow the budget
        (130, False),  # in between, on the day of the change
        (300, True),  # far more than the change explains
        (20, True),  # moved the other way
    ],
)
def test_only_the_expected_change_is_explained(spend, held):
    assert bool(_held(spend, _days(100), _days(150))) is held


@pytest.mark.parametrize(("spend", "held"), [(0, False), (300, True)])
def test_a_fully_paused_platform_may_stop_but_not_run_away(spend, held):
    paused = [{"spend": 0.0}] * 14
    assert bool(_held(spend, _days(100), paused)) is held


@pytest.mark.parametrize(
    ("platform", "action", "after", "amount", "factor"),
    [
        ("meta", "budget_increase", {"daily_budget": "12000"}, 20, 1.2),
        ("meta", "budget_decrease", {"daily_budget": "8000"}, 20, 0.8),
        ("google", "budget_increase", {"budget_micros": 150_000_000}, 50, 1.5),
        ("tiktok", "budget_decrease", {"budget": 50.0}, 50, 0.5),
        ("snapchat", "budget_increase", {"daily_budget_micro": 20_000_000}, 10, 2),
        ("meta", "pause_campaign", {"status": "PAUSED"}, None, 0),
        # Nothing reliable to go on: the change explains nothing.
        ("meta", "budget_increase", {"status": "ACTIVE"}, 20, None),
        ("meta", "budget_increase", {"daily_budget": "2000"}, 20, None),
        ("meta", "budget_increase", None, 20, None),
        ("meta", "budget_increase", {"daily_budget": "12000"}, "x", None),
        ("unknown", "budget_increase", {"daily_budget": 12000}, 20, None),
        ("meta", "bid_increase", {"daily_budget": "12000"}, 20, None),
    ],
)
def test_budget_factor_follows_each_platforms_units(
    platform, action, after, amount, factor
):
    result = budget_factor(platform, action, after, {"amount": amount})
    assert result == (factor if factor is None else pytest.approx(factor))
