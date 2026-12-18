"""ROAS alerts shared by the alerts task and GET /predictions/alerts.

Two kinds of alert, both in the shape the ROAS alerts widget renders
(campaign_id, campaign_name, type, severity, message, recommendation):

- threshold alerts from a campaign's ROAS (below break-even, or strong
  enough to scale);
- anomaly alerts from the z-score detector over daily campaign metrics.
"""

from datetime import timedelta
from typing import Any, Iterable

# MLPrediction.prediction_type for stored alert sets.
ROAS_ALERTS_PREDICTION_TYPE = "roas_alerts"
ROAS_ALERTS_MODEL_TYPE = "roas_thresholds_zscore"
ROAS_ALERTS_MODEL_VERSION = "1"

# The task runs every 30 minutes; a stored set older than this is stale and
# the endpoint recomputes instead of serving it.
ROAS_ALERTS_MAX_AGE = timedelta(hours=2)
# Stored sets are deleted once expired, so the table does not grow forever.
ROAS_ALERTS_RETENTION = timedelta(days=1)

_ANOMALY_COPY = {
    "roas": ("ROAS", "Check recent creative, audience or tracking changes"),
    "cpa": ("CPA", "Review bids and conversion tracking"),
    "spend": ("Spend", "Check pacing and budget changes"),
}


def threshold_alerts(campaigns: Iterable[Any]) -> list[dict[str, Any]]:
    """Alerts from each campaign's current ROAS."""
    alerts: list[dict[str, Any]] = []
    for campaign in campaigns:
        roas = campaign.roas
        if roas and roas < 1.0:
            alerts.append(
                {
                    "campaign_id": campaign.id,
                    "campaign_name": campaign.name,
                    "type": "low_roas",
                    "severity": "critical" if roas < 0.5 else "high",
                    "message": f"ROAS is {roas:.2f}x - below break-even",
                    "recommendation": "Consider pausing or reducing budget",
                }
            )
        if roas and roas > 3.0:
            alerts.append(
                {
                    "campaign_id": campaign.id,
                    "campaign_name": campaign.name,
                    "type": "scaling_opportunity",
                    "severity": "info",
                    "message": f"ROAS is {roas:.2f}x - excellent performance",
                    "recommendation": "Consider increasing budget by 20-30%",
                }
            )
    return alerts


def anomaly_alert(
    campaign: Any,
    metric: str,
    severity: str,
    zscore: float,
    current_value: float,
    baseline: float,
) -> dict[str, Any]:
    """An anomaly alert for one campaign metric."""
    label, recommendation = _ANOMALY_COPY.get(
        metric, (metric.upper(), "Investigate the change")
    )
    direction = "above" if current_value > baseline else "below"
    return {
        "campaign_id": campaign.id,
        "campaign_name": campaign.name,
        "type": f"{metric}_anomaly",
        "severity": severity,
        "message": (
            f"{label} is {current_value:.2f}, {direction} its recent "
            f"average of {baseline:.2f} (z={zscore:.1f})"
        ),
        "recommendation": recommendation,
        "metric": metric,
        "z_score": zscore,
        "current_value": current_value,
        "baseline": baseline,
    }
