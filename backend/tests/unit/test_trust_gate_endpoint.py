# =============================================================================
# Stratum AI - Trust Gate Endpoint Adapter Tests
# =============================================================================
"""Unit tests for the FactSignalHealthDaily → stratum SignalHealth adapter
behind GET /trust/tenant/{id}/trust-gate and POST .../trust-gate/evaluate.

The adapter is the seam between the rolled-up daily table and the real
trust-gate engine; these lock in the safety default (no data blocks
automation) and the row mapping (EMQ rescale, worst-platform freshness).
"""

from datetime import date, timedelta

import pytest

from app.api.v1.endpoints.trust_layer import GateInputs, _signal_health_from_rows
from app.models.trust_layer import SignalHealthStatus
from app.quality.metric_history import split_daily_metrics
from app.stratum.core.trust_gate import GateDecision, TrustGate, get_autopilot_mode
from app.stratum.models import AutomationAction, Platform

pytestmark = pytest.mark.unit


class _Row:
    """Minimal stand-in for a FactSignalHealthDaily row."""

    def __init__(self, emq_score=None, freshness_minutes=None):
        self.emq_score = emq_score
        self.freshness_minutes = freshness_minutes
        self.status = SignalHealthStatus.OK


def test_no_rows_is_critical_and_frozen():
    """Unknown data quality must never wave automation through."""
    health = _signal_health_from_rows([])

    assert health.overall_score == 0.0
    assert health.status == "critical"
    assert health.issues

    mode, _reason = get_autopilot_mode(health)
    assert mode == "frozen"

    result = TrustGate().evaluate(
        health,
        AutomationAction(
            platform=Platform.META,
            account_id="",
            entity_type="campaign",
            entity_id="camp-1",
            action_type="increase_budget",
        ),
    )
    assert result.decision == GateDecision.BLOCK


def test_healthy_rows_produce_healthy_composite():
    rows = [
        _Row(emq_score=90.0, freshness_minutes=15),
        _Row(emq_score=85.0, freshness_minutes=30),
    ]
    health = _signal_health_from_rows(rows)

    assert health.status == "healthy"
    assert health.overall_score >= 70
    # EMQ is rescaled from the 0-100 daily rows to the calculator's 0-10
    # input and back — a healthy input must stay healthy, not collapse.
    assert health.emq_score >= 80


def test_stale_data_degrades_freshness_component():
    fresh = _signal_health_from_rows([_Row(emq_score=90.0, freshness_minutes=10)])
    stale = _signal_health_from_rows([_Row(emq_score=90.0, freshness_minutes=2000)])

    assert stale.freshness_score < fresh.freshness_score
    assert stale.overall_score < fresh.overall_score


def test_worst_platform_freshness_wins():
    """One stale platform should drag the composite, not be averaged away."""
    mixed = _signal_health_from_rows(
        [
            _Row(emq_score=90.0, freshness_minutes=10),
            _Row(emq_score=90.0, freshness_minutes=2000),
        ]
    )
    all_fresh = _signal_health_from_rows(
        [
            _Row(emq_score=90.0, freshness_minutes=10),
            _Row(emq_score=90.0, freshness_minutes=30),
        ]
    )
    assert mixed.freshness_score < all_fresh.freshness_score


# =============================================================================
# Variance and anomaly inputs
# =============================================================================

_AS_OF = date(2026, 12, 28)
_ROWS = [_Row(emq_score=90.0, freshness_minutes=10)]


def _days(count, spend_cents=10_000, conversions=10, revenue_cents=40_000):
    """``count`` slightly varying days before ``_AS_OF``, as query rows."""
    return [
        (
            _AS_OF - timedelta(days=i + 1),
            spend_cents + (i % 3) * 100,
            conversions + i % 2,
            revenue_cents + (i % 3) * 500,
        )
        for i in range(count)
    ]


def _anomaly_inputs(today, history_days=14):
    current, history = split_daily_metrics([today, *_days(history_days)], _AS_OF)
    return GateInputs(current_metrics=current, historical_metrics=history)


def test_spend_spike_lowers_the_anomaly_score():
    normal = _signal_health_from_rows(
        _ROWS, _anomaly_inputs((_AS_OF, 10_100, 10, 40_500))
    )
    spike = _signal_health_from_rows(
        _ROWS, _anomaly_inputs((_AS_OF, 90_000, 10, 40_500))
    )

    assert normal.anomaly_score == 100.0
    assert spike.anomaly_score < 70
    assert spike.overall_score < normal.overall_score
    assert any("spend" in issue for issue in spike.issues)


def test_revenue_gap_lowers_the_variance_score():
    matched = _signal_health_from_rows(
        _ROWS, GateInputs(platform_revenue=1000.0, ga4_revenue=1000.0)
    )
    inflated = _signal_health_from_rows(
        _ROWS, GateInputs(platform_revenue=1500.0, ga4_revenue=1000.0)
    )

    assert matched.variance_score == 100.0
    assert inflated.variance_score == 0.0


def test_measured_inputs_are_not_reported_as_unmeasured():
    inputs = _anomaly_inputs((_AS_OF, 10_100, 10, 40_500), history_days=7)
    inputs.platform_revenue, inputs.ga4_revenue = 1000.0, 1000.0

    assert _signal_health_from_rows(_ROWS, inputs).unmeasured_components == []


def test_missing_inputs_are_reported_as_unmeasured():
    assert _signal_health_from_rows(_ROWS).unmeasured_components == [
        "variance",
        "anomaly",
    ]
    # Too little history to judge the day.
    short = _anomaly_inputs((_AS_OF, 90_000, 10, 40_500), history_days=6)
    assert "anomaly" in _signal_health_from_rows(_ROWS, short).unmeasured_components
    # No metrics for the day itself.
    current, history = split_daily_metrics(_days(14), _AS_OF)
    assert current is None
    no_day = GateInputs(current_metrics=current, historical_metrics=history)
    assert "anomaly" in _signal_health_from_rows(_ROWS, no_day).unmeasured_components
    # No rollup at all.
    assert _signal_health_from_rows([]).unmeasured_components == [
        "emq",
        "freshness",
        "variance",
        "anomaly",
    ]


def test_ratios_are_left_out_when_they_cannot_be_computed():
    """No conversions means no CPA, and no spend means no ROAS; neither is 0."""
    current, _ = split_daily_metrics([(_AS_OF, 0, 0, 0)], _AS_OF)
    assert current == {"spend": 0.0, "conversions": 0.0}
