# =============================================================================
# Stratum AI - Feature Flags System
# =============================================================================
"""
Multi-tenant feature flag system for gating USP features by plan/tenant.

Feature Flags:
- signal_health: Trust layer signal health monitoring
- attribution_variance: Trust layer attribution variance tracking
- ai_recommendations: Intelligence layer recommendations
- anomaly_alerts: Intelligence layer anomaly detection alerts
- creative_fatigue: Intelligence layer creative fatigue detection
- campaign_builder: Execution layer campaign builder
- autopilot_level: Execution layer automation level (0-2)
- superadmin_profitability: Platform owner profitability views
"""

from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, ConfigDict, Field


class AutopilotLevel(int, Enum):
    """Autopilot automation levels."""

    SUGGEST_ONLY = 0  # No automatic writes, only suggestions
    GUARDED_AUTO = 1  # Safe actions within caps, requires signal health OK
    APPROVAL_REQUIRED = 2  # All actions require approval before execution


class PlanTier(str, Enum):
    """Subscription plan tiers."""

    FREE = "free"
    STARTER = "starter"
    PROFESSIONAL = "professional"
    ENTERPRISE = "enterprise"
    CUSTOM = "custom"


# =============================================================================
# Default Feature Flags by Plan
# =============================================================================

DEFAULT_FEATURES_BY_PLAN: Dict[str, Dict[str, Any]] = {
    PlanTier.FREE: {
        "signal_health": False,
        "attribution_variance": False,
        "ai_recommendations": False,
        "anomaly_alerts": False,
        "creative_fatigue": False,
        "campaign_builder": False,
        "autopilot_level": AutopilotLevel.SUGGEST_ONLY,
        "superadmin_profitability": False,
        "max_campaigns": 5,
        "max_users": 2,
        "data_retention_days": 30,
    },
    PlanTier.STARTER: {
        "signal_health": True,
        "attribution_variance": False,
        "ai_recommendations": True,
        "anomaly_alerts": True,
        "creative_fatigue": False,
        "campaign_builder": False,
        "autopilot_level": AutopilotLevel.SUGGEST_ONLY,
        "superadmin_profitability": False,
        "max_campaigns": 20,
        "max_users": 5,
        "data_retention_days": 90,
    },
    PlanTier.PROFESSIONAL: {
        "signal_health": True,
        "attribution_variance": True,
        "ai_recommendations": True,
        "anomaly_alerts": True,
        "creative_fatigue": True,
        "campaign_builder": True,
        "autopilot_level": AutopilotLevel.GUARDED_AUTO,
        "superadmin_profitability": False,
        "max_campaigns": 100,
        "max_users": 20,
        "data_retention_days": 365,
    },
    PlanTier.ENTERPRISE: {
        "signal_health": True,
        "attribution_variance": True,
        "ai_recommendations": True,
        "anomaly_alerts": True,
        "creative_fatigue": True,
        "campaign_builder": True,
        "autopilot_level": AutopilotLevel.APPROVAL_REQUIRED,
        "superadmin_profitability": True,
        "max_campaigns": -1,  # Unlimited
        "max_users": -1,  # Unlimited
        "data_retention_days": -1,  # Unlimited
    },
    PlanTier.CUSTOM: {
        # Custom plans inherit enterprise defaults, overridden per tenant
        "signal_health": True,
        "attribution_variance": True,
        "ai_recommendations": True,
        "anomaly_alerts": True,
        "creative_fatigue": True,
        "campaign_builder": True,
        "autopilot_level": AutopilotLevel.APPROVAL_REQUIRED,
        "superadmin_profitability": True,
        "max_campaigns": -1,
        "max_users": -1,
        "data_retention_days": -1,
    },
}


# =============================================================================
# Feature Flag Models
# =============================================================================


class FeatureFlags(BaseModel):
    """Complete feature flags configuration for a tenant."""

    model_config = ConfigDict(use_enum_values=True)

    # Trust Layer
    signal_health: bool = Field(default=False, description="Signal health monitoring")
    attribution_variance: bool = Field(
        default=False, description="Attribution variance tracking"
    )

    # Intelligence Layer
    ai_recommendations: bool = Field(
        default=False, description="AI-powered recommendations"
    )
    anomaly_alerts: bool = Field(default=True, description="Anomaly detection alerts")
    creative_fatigue: bool = Field(
        default=False, description="Creative fatigue detection"
    )

    # Execution Layer
    campaign_builder: bool = Field(default=False, description="Campaign builder access")
    autopilot_level: int = Field(
        default=0, ge=0, le=2, description="Autopilot automation level"
    )

    # Platform
    superadmin_profitability: bool = Field(
        default=False, description="Superadmin profitability views"
    )

    # Limits
    max_campaigns: int = Field(default=20, description="Maximum number of campaigns")
    max_users: int = Field(default=5, description="Maximum number of users")
    data_retention_days: int = Field(default=90, description="Data retention in days")


class FeatureFlagsUpdate(BaseModel):
    """Request model for updating feature flags."""

    signal_health: Optional[bool] = None
    attribution_variance: Optional[bool] = None
    ai_recommendations: Optional[bool] = None
    anomaly_alerts: Optional[bool] = None
    creative_fatigue: Optional[bool] = None
    campaign_builder: Optional[bool] = None
    autopilot_level: Optional[int] = Field(default=None, ge=0, le=2)
    superadmin_profitability: Optional[bool] = None
    max_campaigns: Optional[int] = None
    max_users: Optional[int] = None
    data_retention_days: Optional[int] = None


# =============================================================================
# Feature Flag Helpers
# =============================================================================


def get_default_features(plan: str) -> Dict[str, Any]:
    """
    Get default feature flags for a plan tier.

    Args:
        plan: Plan tier name (free, starter, professional, enterprise, custom)

    Returns:
        Dict of default feature flags
    """
    plan_lower = plan.lower()
    if plan_lower in DEFAULT_FEATURES_BY_PLAN:
        return DEFAULT_FEATURES_BY_PLAN[plan_lower].copy()
    # Default to starter if unknown plan
    return DEFAULT_FEATURES_BY_PLAN[PlanTier.STARTER].copy()


def merge_features(
    defaults: Dict[str, Any], overrides: Optional[Dict[str, Any]]
) -> Dict[str, Any]:
    """
    Merge default features with tenant-specific overrides.

    Args:
        defaults: Default feature flags from plan
        overrides: Tenant-specific overrides (from feature_flags jsonb)

    Returns:
        Merged feature flags
    """
    if not overrides:
        return defaults.copy()

    merged = defaults.copy()
    for key, value in overrides.items():
        if value is not None:
            merged[key] = value
    return merged


# Entitlement ceilings for tenant self-service updates (B-040).
#
# Autopilot levels are not ordered by privilege: SUGGEST_ONLY never executes,
# APPROVAL_REQUIRED executes after a human approves, GUARDED_AUTO executes on
# its own. Rank them by how much they let the system do unattended.
_AUTOPILOT_RISK_RANK: Dict[int, int] = {
    AutopilotLevel.SUGGEST_ONLY: 0,
    AutopilotLevel.APPROVAL_REQUIRED: 1,
    AutopilotLevel.GUARDED_AUTO: 2,
}
# Plan limits where -1 means unlimited.
_LIMIT_FIELDS = frozenset({"max_campaigns", "max_users", "data_retention_days"})


def _entitlement_rank(field: str, value: Any) -> float:
    """Map a feature value onto a scale where larger means more entitlement."""
    if isinstance(value, bool):
        return float(value)
    if field == "autopilot_level":
        # Unknown levels rank above everything so they can never be self-granted.
        return float(_AUTOPILOT_RISK_RANK.get(int(value), len(_AUTOPILOT_RISK_RANK)))
    if field in _LIMIT_FIELDS:
        # -1 is unlimited; any other negative is nonsense and is treated the
        # same way, so it cannot slip through as a "lower" value.
        return float("inf") if int(value) < 0 else float(value)
    return float(value)


def entitlement_violations(
    plan_defaults: Dict[str, Any],
    current: Dict[str, Any],
    updates: Dict[str, Any],
) -> list[str]:
    """
    Return the fields a tenant update would raise beyond what it may grant itself.

    A tenant may lower any flag or limit, and may restore anything up to the
    higher of its plan default and its current effective value (so values a
    superadmin granted can be re-sent unchanged). Raising beyond that ceiling is
    reserved for the superadmin routes.
    """
    violations: list[str] = []
    for field, value in updates.items():
        if value is None:
            continue
        ceilings = [
            _entitlement_rank(field, source[field])
            for source in (plan_defaults, current)
            if source.get(field) is not None
        ]
        ceiling = max(ceilings) if ceilings else float("-inf")
        if _entitlement_rank(field, value) > ceiling:
            violations.append(field)
    return violations


def can(features: Dict[str, Any], feature_name: str) -> bool:
    """
    Check if a feature is enabled.

    Args:
        features: Feature flags dict
        feature_name: Name of feature to check

    Returns:
        True if feature is enabled
    """
    value = features.get(feature_name)
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value > 0
    return bool(value)


def get_autopilot_caps() -> Dict[str, Any]:
    """
    Get default caps for autopilot actions.

    Returns:
        Dict with cap values:
        - max_daily_budget_change: Max absolute budget change per day
        - max_budget_pct_change: Max percentage budget change per action
        - max_actions_per_day: Max automated actions per day
    """
    return {
        "max_daily_budget_change": 500.0,  # Max $500 per day
        "max_budget_pct_change": 30.0,  # Max 30% change per action
        "max_actions_per_day": 10,  # Max 10 automated actions per day
    }


def get_autopilot_level(features: Dict[str, Any]) -> AutopilotLevel:
    """
    Get the autopilot level from features.

    Args:
        features: Feature flags dict

    Returns:
        AutopilotLevel enum value
    """
    level = features.get("autopilot_level", 0)
    try:
        return AutopilotLevel(level)
    except ValueError:
        return AutopilotLevel.SUGGEST_ONLY


def is_autopilot_blocked(features: Dict[str, Any], signal_health_status: str) -> bool:
    """
    Check if autopilot should be blocked due to signal health.

    Args:
        features: Feature flags dict
        signal_health_status: Current signal health status (healthy/risk/degraded/critical)

    Returns:
        True if autopilot should be blocked
    """
    autopilot_level = get_autopilot_level(features)

    # Suggest-only never auto-executes, so not "blocked"
    if autopilot_level == AutopilotLevel.SUGGEST_ONLY:
        return False

    # Block if signal health is degraded or critical
    if signal_health_status in ["degraded", "critical"]:
        return True

    return False


def validate_action_within_caps(
    features: Dict[str, Any],
    action_type: str,
    change_pct: float,
) -> tuple[bool, Optional[str]]:
    """
    Validate if an action is within allowed caps.

    Default caps:
    - Budget increase: max 30% per day
    - Budget decrease: max 20% per day

    Args:
        features: Feature flags dict
        action_type: Type of action (budget_increase, budget_decrease)
        change_pct: Percentage change

    Returns:
        Tuple of (is_valid, error_message)
    """
    max_increase = features.get("max_budget_increase_pct", 30.0)
    max_decrease = features.get("max_budget_decrease_pct", 20.0)

    if action_type == "budget_increase" and change_pct > max_increase:
        return False, f"Budget increase {change_pct:.1f}% exceeds max {max_increase}%"

    if action_type == "budget_decrease" and change_pct > max_decrease:
        return False, f"Budget decrease {change_pct:.1f}% exceeds max {max_decrease}%"

    return True, None


# =============================================================================
# Feature Categories (for UI grouping)
# =============================================================================

FEATURE_CATEGORIES = {
    "trust_layer": {
        "name": "Trust Layer",
        "description": "Data quality and transparency features",
        "features": ["signal_health", "attribution_variance"],
    },
    "intelligence_layer": {
        "name": "Intelligence Layer",
        "description": "AI-powered insights and recommendations",
        "features": ["ai_recommendations", "anomaly_alerts", "creative_fatigue"],
    },
    "execution_layer": {
        "name": "Execution Layer",
        "description": "Campaign building and automation",
        "features": ["campaign_builder", "autopilot_level"],
    },
    "platform": {
        "name": "Platform Features",
        "description": "Platform-level features",
        "features": ["superadmin_profitability"],
    },
    "limits": {
        "name": "Usage Limits",
        "description": "Account usage limits",
        "features": ["max_campaigns", "max_users", "data_retention_days"],
    },
}


FEATURE_DESCRIPTIONS = {
    "signal_health": "Monitor data quality with EMQ scores and event loss tracking",
    "attribution_variance": "Track differences between platform and GA4 attribution",
    "ai_recommendations": "Get AI-powered recommendations for campaign optimization",
    "anomaly_alerts": "Receive alerts when metrics show unusual patterns",
    "creative_fatigue": "Detect when creatives are losing effectiveness",
    "campaign_builder": "Create and publish campaigns directly from Stratum AI",
    "autopilot_level": "Automation level: 0=Suggest, 1=Auto with caps, 2=Approval required",
    "superadmin_profitability": "Access platform-wide profitability and usage analytics",
    "max_campaigns": "Maximum number of active campaigns",
    "max_users": "Maximum number of team members",
    "data_retention_days": "How long historical data is kept",
}
