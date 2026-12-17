# =============================================================================
# Stratum AI - No automatic execution below signal health 70 (B-028)
# =============================================================================
"""Owner decision (2026-12-17): budget cuts below 70 are held, not auto-run.

CLAUDE.md: >= 70 PASS, 40-69 HOLD (never auto-execute), < 40 BLOCK. The trust
gate used a 60 "conservative" threshold, so reduce_budget, reduce_bid and
pause_underperforming auto-executed at 60-69 and were listed as allowed at
40-69. Tenant settings could also lower the pass line below 70.

Emergency stops (pause_all, emergency_stop) stay always-allowed: they reduce
risk and are the documented escape hatch.
"""

import pytest

from app.stratum.core.trust_gate import (
    GateDecision,
    TrustGate,
    TrustGateConfig,
    get_autopilot_mode,
)
from app.stratum.models import AutomationAction, Platform, SignalHealth

pytestmark = pytest.mark.unit

_CUTS = ["reduce_budget", "reduce_bid", "pause_underperforming"]


def _health(score: float) -> SignalHealth:
    return SignalHealth(
        overall_score=score,
        emq_score=score,
        freshness_score=score,
        variance_score=score,
        anomaly_score=score,
        status=(
            "healthy" if score >= 70 else ("degraded" if score >= 40 else "critical")
        ),
        issues=[],
    )


def _action(action_type: str) -> AutomationAction:
    return AutomationAction(
        platform=Platform.META,
        account_id="act_1",
        entity_type="campaign",
        entity_id="c1",
        action_type=action_type,
        parameters={},
    )


@pytest.mark.parametrize("action_type", _CUTS)
@pytest.mark.parametrize(
    "score,decision",
    [
        (70.0, GateDecision.PASS),
        (69.99, GateDecision.HOLD),
        (60.0, GateDecision.HOLD),
        (40.0, GateDecision.HOLD),
        (39.99, GateDecision.BLOCK),
    ],
)
def test_cuts_follow_the_70_40_bands(action_type, score, decision):
    result = TrustGate().evaluate(_health(score), _action(action_type))
    assert result.decision == decision


@pytest.mark.parametrize("score", [65.0, 50.0])
def test_cuts_are_not_listed_as_allowed_below_70(score):
    allowed, restricted = TrustGate().get_allowed_actions(_health(score))

    for action in _CUTS:
        assert action not in allowed
        assert action in restricted
    assert "pause_all" in allowed  # emergency stop stays available


def test_emergency_stop_still_passes_at_any_score():
    result = TrustGate().evaluate(_health(10.0), _action("emergency_stop"))
    assert result.decision == GateDecision.PASS


@pytest.mark.parametrize(
    "settings,expected_pass,expected_hold",
    [
        ({"trust_threshold_autopilot": 10, "trust_threshold_alert": 0}, 70.0, 40.0),
        ({"trust_threshold_autopilot": 69.9}, 70.0, 40.0),
        ({"trust_threshold_autopilot": 85, "trust_threshold_alert": 55}, 85.0, 55.0),
    ],
)
def test_tenant_settings_can_raise_but_not_lower_the_bands(
    settings, expected_pass, expected_hold
):
    config = TrustGateConfig.from_tenant_settings(settings)

    assert config.pass_threshold == expected_pass
    assert config.hold_threshold == expected_hold


def test_low_tenant_threshold_no_longer_passes_a_cut():
    gate = TrustGate(
        TrustGateConfig.from_tenant_settings(
            {"trust_threshold_autopilot": 10, "trust_threshold_alert": 0}
        )
    )
    assert gate.evaluate(_health(15.0), _action("reduce_budget")).decision == (
        GateDecision.BLOCK
    )
    assert gate.evaluate(_health(55.0), _action("update_budget")).decision == (
        GateDecision.HOLD
    )


@pytest.mark.parametrize("score", [65.0, 50.0])
def test_mode_reason_says_actions_are_held(score):
    _, reason = get_autopilot_mode(_health(score))
    assert "held" in reason.lower()


# --- Trust-gate review follow-ups (F1, F2) -----------------------------------


def _gate_with(**config_kwargs):
    from app.stratum.core.trust_gate import TrustGate, TrustGateConfig

    return TrustGate(TrustGateConfig(**config_kwargs))


def test_direct_config_cannot_lower_the_pass_line():
    """F2: building TrustGateConfig directly must not bypass the 70 floor."""
    gate = _gate_with(pass_threshold=50.0, conservative_threshold=50.0)
    assert gate._get_threshold_for_action(_action("update_budget")) == 70.0
    assert gate._get_threshold_for_action(_action("reduce_budget")) == 70.0


def test_direct_config_cannot_lower_the_hold_line():
    gate = _gate_with(hold_threshold=10.0)
    decision, _ = gate._make_decision(30.0, 70.0, _action("update_budget"))
    assert decision.value == "block"


def test_high_risk_never_below_a_stricter_tenant_pass_line():
    """F1: a tenant pass line of 90 also applies to high-risk actions."""
    gate = _gate_with(pass_threshold=90.0)
    assert gate._get_threshold_for_action(_action("increase_budget")) == 90.0
    decision, _ = gate._make_decision(
        85.0,
        gate._get_threshold_for_action(_action("increase_budget")),
        _action("increase_budget"),
    )
    assert decision.value == "hold"
