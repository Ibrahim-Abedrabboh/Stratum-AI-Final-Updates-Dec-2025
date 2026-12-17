# =============================================================================
# Stratum AI - Missing signal data must block automation (B-024)
# =============================================================================
"""CLAUDE.md: treat missing or stale signal data as blocked.

Before B-024 three calculators substituted optimistic defaults for missing
inputs: SignalHealthCalculator().calculate() with no data scored 72
"healthy" (above the 70 PASS line), the daily rollup's determine_status
returned OK for all-None metrics, and analytics signal_health(None, None)
returned HEALTHY with "automation can proceed".
"""

import math
from datetime import UTC, datetime, timedelta

import pytest

pytestmark = pytest.mark.unit


# -----------------------------------------------------------------------------
# Composite calculator (stratum)
# -----------------------------------------------------------------------------
class TestCalculatorMissingInputs:
    @pytest.mark.parametrize(
        "kwargs",
        [
            {},
            {"emq_scores": [9.0, 9.0]},  # no freshness timestamp
            {"last_data_received": datetime.now(UTC)},  # no EMQ
            {"emq_scores": [], "last_data_received": datetime.now(UTC)},
        ],
    )
    def test_missing_required_input_is_critical(self, kwargs):
        from app.stratum.core.signal_health import SignalHealthCalculator

        health = SignalHealthCalculator().calculate(**kwargs)

        assert health.status == "critical"
        assert health.overall_score < 40
        assert health.is_autopilot_safe() is False

    def test_trust_gate_blocks_on_missing_data(self):
        from app.stratum.core.signal_health import SignalHealthCalculator
        from app.stratum.core.trust_gate import TrustGate
        from app.stratum.integration import create_automation_action

        health = SignalHealthCalculator().calculate()
        action = create_automation_action(
            "meta", "acct_1", "campaign", "camp_1", "update_budget"
        )

        result = TrustGate().evaluate(health, action)

        assert result.decision.value == "block"

    def test_complete_healthy_inputs_still_pass(self):
        from app.stratum.core.signal_health import SignalHealthCalculator

        health = SignalHealthCalculator().calculate(
            emq_scores=[9.0, 9.0],
            last_data_received=datetime.now(UTC) - timedelta(hours=1),
        )
        assert health.status == "healthy"


# -----------------------------------------------------------------------------
# Daily rollup status (feeds autopilot/gate.py)
# -----------------------------------------------------------------------------
class TestRollupStatusMissingInputs:
    @pytest.mark.parametrize(
        "emq,loss,freshness,api_err",
        [
            (None, None, None, None),
            (None, 1.0, 10, 0.1),  # EMQ missing
            (95.0, 1.0, None, 0.1),  # freshness missing
            (math.nan, 1.0, 10, 0.1),  # EMQ NaN
            (95.0, 1.0, math.nan, 0.1),  # freshness NaN
        ],
    )
    def test_missing_core_metric_is_critical(self, emq, loss, freshness, api_err):
        from app.models.trust_layer import SignalHealthStatus
        from app.tasks.signal_health_rollup import determine_status

        assert determine_status(emq, loss, freshness, api_err) == (
            SignalHealthStatus.CRITICAL
        )

    def test_complete_healthy_metrics_are_ok(self):
        from app.models.trust_layer import SignalHealthStatus
        from app.tasks.signal_health_rollup import determine_status

        assert determine_status(95.0, 1.0, 10, 0.1) == SignalHealthStatus.OK


# -----------------------------------------------------------------------------
# Analytics signal_health (feeds recommendations)
# -----------------------------------------------------------------------------
class TestAnalyticsSignalHealthMissingEmq:
    def test_missing_emq_suspends_automation(self):
        from app.analytics.logic.signal_health import (
            should_suspend_automation,
            signal_health,
        )

        result = signal_health(None, None)

        assert should_suspend_automation(result) is True
        assert not any("can proceed" in a for a in result.actions)

    def test_present_healthy_emq_still_healthy(self):
        from app.analytics.logic.signal_health import (
            should_suspend_automation,
            signal_health,
        )

        result = signal_health(95.0, 1.0)
        assert should_suspend_automation(result) is False


# -----------------------------------------------------------------------------
# EMQ-service bridge
# -----------------------------------------------------------------------------
class TestEmqBridgeMissingDrivers:
    @pytest.mark.parametrize(
        "drivers",
        [
            [],
            [{"name": "Pixel Coverage", "value": 95}],  # no match rate / freshness
            [{"name": "Event Match Rate", "value": 95}],  # no freshness
        ],
    )
    def test_missing_core_drivers_block(self, drivers):
        from app.stratum.integration import StratumIntegration

        health = StratumIntegration().calculate_signal_health_from_emq_response(
            {"drivers": drivers}
        )

        assert health.status == "critical"
        assert health.is_autopilot_safe() is False
