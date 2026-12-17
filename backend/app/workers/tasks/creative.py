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
from sqlalchemy.exc import SQLAlchemyError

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
        # Capture ids up front: committing per tenant expires ORM objects.
        tenant_ids = list(
            db.execute(select(Tenant.id).where(Tenant.is_deleted == False)).scalars()
        )

        total_updated = 0
        alerts_sent = 0
        failed = 0
        alerts_failed = 0
        tenants_failed = 0
        now = datetime.now(UTC)

        for tenant_id in tenant_ids:
            # RLS: this iteration reads and writes this tenant only. Each
            # tenant is committed before the next one is scoped.
            set_current_tenant(tenant_id)
            assets = (
                db.execute(
                    select(CreativeAsset).where(
                        CreativeAsset.tenant_id == tenant_id,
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

            try:
                db.commit()
            except SQLAlchemyError as e:
                # One tenant's failed save must not stop the others.
                db.rollback()
                tenants_failed += 1
                logger.error(f"Fatigue save failed for tenant {tenant_id}: {e}")
                continue

            # Alerts go out only once the scores they report are saved;
            # otherwise a failed commit would re-alert on the next run.
            # Delivery is at most once: a failed publish is logged, not
            # retried, because the saved score no longer crosses the line.
            for alert in pending_alerts:
                try:
                    publish_event(tenant_id, "creative_fatigue_alert", alert)
                    alerts_sent += 1
                except Exception as e:  # noqa: BLE001 - keep sweeping
                    alerts_failed += 1
                    logger.error(
                        f"Fatigue alert publish failed for asset "
                        f"{alert['asset_id']}: {e}"
                    )

    logger.info(
        f"Updated {total_updated} fatigue scores, sent {alerts_sent} alerts, "
        f"{failed} assets failed, {alerts_failed} alerts failed, "
        f"{tenants_failed} tenants failed"
    )
    return {
        "updated": total_updated,
        "alerts": alerts_sent,
        "failed": failed,
        "alerts_failed": alerts_failed,
        "tenants_failed": tenants_failed,
    }
