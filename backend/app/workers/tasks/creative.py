# =============================================================================
# Stratum AI - Creative Fatigue Tasks
# =============================================================================
"""
Background tasks for creative fatigue analysis and alerting.
"""

from datetime import UTC, datetime

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import select

from app.db.session import SyncSessionLocal
from app.db.tenant_context import set_current_tenant
from app.models import CreativeAsset, Tenant
from app.services.asset_fatigue import FATIGUED_THRESHOLD, asset_fatigue_score
from app.workers.tasks.helpers import publish_event

logger = get_task_logger(__name__)


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.calculate_all_fatigue_scores")
def calculate_all_fatigue_scores():
    """
    Recalculate the fatigue score of every live creative asset.
    Scheduled daily by Celery beat.
    """
    logger.info("Starting creative fatigue calculation")

    with SyncSessionLocal() as db:
        tenants = (
            db.execute(select(Tenant).where(Tenant.is_deleted == False)).scalars().all()
        )

        total_updated = 0
        alerts_sent = 0
        failed = 0
        now = datetime.now(UTC)

        for tenant in tenants:
            # RLS: this iteration reads and writes this tenant only. Each
            # tenant is committed before the next one is scoped.
            set_current_tenant(tenant.id)
            assets = (
                db.execute(
                    select(CreativeAsset).where(
                        CreativeAsset.tenant_id == tenant.id,
                        CreativeAsset.is_deleted == False,
                    )
                )
                .scalars()
                .all()
            )

            pending_alerts = []
            for asset in assets:
                try:
                    previous = asset.fatigue_score or 0.0
                    score = asset_fatigue_score(asset, now=now)
                except (ValueError, TypeError, ArithmeticError) as e:
                    # Bad stats on one asset must not stop the sweep.
                    failed += 1
                    logger.error(f"Fatigue calc failed for asset {asset.id}: {e}")
                    continue
                asset.fatigue_score = score
                total_updated += 1

                # Alert once, when the asset first crosses the threshold.
                if previous < FATIGUED_THRESHOLD <= score:
                    pending_alerts.append(
                        {
                            "asset_id": asset.id,
                            "asset_name": asset.name,
                            "fatigue_score": score,
                        }
                    )

            db.commit()

            # Alerts go out only once the scores they report are saved;
            # otherwise a failed commit would re-alert on the next run.
            for alert in pending_alerts:
                publish_event(tenant.id, "creative_fatigue_alert", alert)
                alerts_sent += 1

    logger.info(
        f"Updated {total_updated} fatigue scores, sent {alerts_sent} alerts, "
        f"{failed} failed"
    )
    return {"updated": total_updated, "alerts": alerts_sent, "failed": failed}
