# =============================================================================
# Stratum AI - ML Prediction Tasks
# =============================================================================
"""
Background tasks for ML predictions and ROAS alerts.
"""

import hashlib
import json
from datetime import UTC, datetime

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import delete, select

from app.db.session import SyncSessionLocal
from app.db.tenant_context import set_current_tenant
from app.ml.roas_alerts import (
    ROAS_ALERTS_MODEL_TYPE,
    ROAS_ALERTS_MODEL_VERSION,
    ROAS_ALERTS_PREDICTION_TYPE,
    ROAS_ALERTS_RETENTION,
    anomaly_alert,
    threshold_alerts,
)
from app.models import Campaign, MLPrediction, Tenant
from app.workers.locks import with_distributed_lock
from app.workers.tasks.helpers import (
    calculate_task_confidence,
    disabled_placeholder_task,
    publish_event,
)

logger = get_task_logger(__name__)


@shared_task
def run_live_predictions(tenant_id: int):
    """Disabled placeholder (B-079).

    It constructed ROASOptimizer with an argument it does not take, called a
    nonexistent predict_campaign and built MLPrediction with column names the
    model does not have; the swallowed TypeError made it report success with
    zero predictions. The predictions API computes its views on read, and
    POST /predictions/refresh now queues generate_roas_alerts.
    """
    disabled_placeholder_task(
        "run_live_predictions", "no prediction model is wired to stored predictions"
    )


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.run_all_tenant_predictions")
@with_distributed_lock(timeout=1800)
def run_all_tenant_predictions():
    """
    Queue ROAS anomaly alerts for every live tenant.
    Scheduled every 30 minutes by Celery beat.
    """
    logger.info("Queueing ROAS alerts for all tenants")

    with SyncSessionLocal() as db:
        tenants = (
            db.execute(select(Tenant).where(Tenant.is_deleted == False)).scalars().all()
        )

        task_count = 0
        for tenant in tenants:
            # RLS: this iteration reads and writes this tenant only.
            set_current_tenant(tenant.id)
            # ROAS anomaly alerting. The placeholder run_live_predictions is
            # no longer dispatched (B-079).
            generate_roas_alerts.delay(tenant.id)
            task_count += 1

    logger.info(f"Queued ROAS alerts for {task_count} tenants")
    return {"tasks_queued": task_count}


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=2,
)
def generate_roas_alerts(self, tenant_id: int):
    """
    Generate ROAS/CPA/spend anomaly alerts for a tenant's active campaigns.

    Builds a per-campaign daily time series from ``campaign_metrics`` and runs
    the z-score anomaly detector, emitting HIGH/CRITICAL anomalies as real-time
    alerts.
    """
    from app.analytics.logic.anomalies import detect_anomalies
    from app.analytics.logic.types import AnomalyParams
    from app.base_models import CampaignMetric

    logger.info(f"Generating ROAS alerts for tenant {tenant_id}")

    params = AnomalyParams(metrics_to_check=["roas", "cpa", "spend"])
    # Baseline window plus today's value.
    lookback = params.window_days + 1

    def _roas(m: "CampaignMetric") -> float:
        spend = (m.spend_cents or 0) / 100.0
        return ((m.revenue_cents or 0) / 100.0) / spend if spend > 0 else 0.0

    def _cpa(m: "CampaignMetric") -> float:
        conv = m.conversions or 0
        return ((m.spend_cents or 0) / 100.0) / conv if conv > 0 else 0.0

    def _spend(m: "CampaignMetric") -> float:
        return (m.spend_cents or 0) / 100.0

    with SyncSessionLocal() as db:
        campaigns = (
            db.execute(
                select(Campaign).where(
                    Campaign.tenant_id == tenant_id,
                    Campaign.is_deleted == False,
                    Campaign.status == "active",
                )
            )
            .scalars()
            .all()
        )

        alerts = []
        for campaign in campaigns:
            try:
                # Most-recent `lookback` daily rows, then order oldest -> newest.
                rows = (
                    db.execute(
                        select(CampaignMetric)
                        .where(
                            CampaignMetric.campaign_id == campaign.id,
                            CampaignMetric.tenant_id == tenant_id,
                        )
                        .order_by(CampaignMetric.date.desc())
                        .limit(lookback)
                    )
                    .scalars()
                    .all()
                )
                rows = list(reversed(rows))

                # Need >=3 baseline points plus today for a meaningful z-score.
                if len(rows) < 4:
                    continue

                history, today = rows[:-1], rows[-1]
                metrics_series = {
                    "roas": [_roas(m) for m in history],
                    "cpa": [_cpa(m) for m in history],
                    "spend": [_spend(m) for m in history],
                }
                current_values = {
                    "roas": _roas(today),
                    "cpa": _cpa(today),
                    "spend": _spend(today),
                }

                for anomaly in detect_anomalies(metrics_series, current_values, params):
                    if not anomaly.is_anomaly:
                        continue
                    severity = getattr(anomaly.severity, "value", anomaly.severity)
                    if severity not in ("high", "critical"):
                        continue

                    alerts.append(
                        anomaly_alert(
                            campaign,
                            metric=anomaly.metric,
                            severity=severity,
                            zscore=anomaly.zscore,
                            current_value=anomaly.current_value,
                            baseline=anomaly.baseline_mean,
                        )
                    )

            # Narrow catch: data-shape issues skip one campaign. A call-signature
            # regression (TypeError) must NOT be swallowed here — that is exactly
            # what previously made this task silently emit zero alerts.
            except (ValueError, KeyError, ZeroDivisionError) as e:
                logger.error(f"Alert generation failed for campaign {campaign.id}: {e}")

        # Store the full set for GET /predictions/alerts (B-079): ROAS
        # threshold alerts plus the anomalies, and drop expired sets.
        stored = threshold_alerts(campaigns) + alerts
        now = datetime.now(UTC)
        result = {"alerts": stored, "generated_at": now.isoformat()}
        db.execute(
            delete(MLPrediction).where(
                MLPrediction.tenant_id == tenant_id,
                MLPrediction.prediction_type == ROAS_ALERTS_PREDICTION_TYPE,
                MLPrediction.expires_at < now,
            )
        )
        db.add(
            MLPrediction(
                tenant_id=tenant_id,
                prediction_type=ROAS_ALERTS_PREDICTION_TYPE,
                model_type=ROAS_ALERTS_MODEL_TYPE,
                model_version=ROAS_ALERTS_MODEL_VERSION,
                input_hash=hashlib.sha256(
                    json.dumps(stored, sort_keys=True, default=str).encode()
                ).hexdigest(),
                prediction_result=result,
                prediction_value=float(len(stored)),
                predicted_at=now,
                expires_at=now + ROAS_ALERTS_RETENTION,
            )
        )
        db.commit()

    # Publish real-time anomaly alerts once they are stored.
    for alert in alerts:
        publish_event(tenant_id, "roas_alert", alert)

    logger.info(f"Generated {len(alerts)} ROAS alerts for tenant {tenant_id}")
    return {"alerts": len(alerts), "stored": len(stored)}
