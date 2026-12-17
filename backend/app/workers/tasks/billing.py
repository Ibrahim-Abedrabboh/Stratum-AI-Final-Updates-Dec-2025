# =============================================================================
# Stratum AI - Billing & Usage Tasks
# =============================================================================
"""
Background tasks for cost allocation and usage tracking.
"""

from datetime import UTC, datetime, timedelta

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import func, select

from app.db.session import SyncSessionLocal
from app.db.tenant_context import set_current_tenant
from app.models import Campaign, CampaignMetric, Tenant
from app.workers.locks import with_distributed_lock
from app.workers.tasks.helpers import disabled_placeholder_task

logger = get_task_logger(__name__)


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.calculate_cost_allocation")
def calculate_cost_allocation():
    """Disabled placeholder (B-079), removed from the beat schedule.

    It summed yesterday's spend by platform (one query per metric row) and
    then threw the result away.
    """
    disabled_placeholder_task(
        "calculate_cost_allocation", "allocations are not stored anywhere yet"
    )


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.calculate_usage_rollup")
@with_distributed_lock(timeout=1800)
def calculate_usage_rollup():
    """
    Calculate usage metrics for billing purposes.
    Scheduled daily by Celery beat.
    """
    logger.info("Starting usage rollup calculation")

    with SyncSessionLocal() as db:
        tenants = (
            db.execute(select(Tenant).where(Tenant.is_deleted == False)).scalars().all()
        )

        rollups = []
        for tenant in tenants:
            # RLS: this iteration reads and writes this tenant only.
            set_current_tenant(tenant.id)
            try:
                # Count active campaigns
                active_campaigns = db.execute(
                    select(func.count(Campaign.id)).where(
                        Campaign.tenant_id == tenant.id,
                        Campaign.is_deleted == False,
                        Campaign.status == "active",
                    )
                ).scalar()

                # Calculate MTD spend
                month_start = datetime.now(UTC).replace(day=1).date()
                mtd_spend = (
                    db.execute(
                        select(func.sum(CampaignMetric.spend_cents)).where(
                            CampaignMetric.tenant_id == tenant.id,
                            CampaignMetric.date >= month_start,
                        )
                    ).scalar()
                    or 0
                )

                rollup = {
                    "tenant_id": tenant.id,
                    "active_campaigns": active_campaigns,
                    "mtd_spend_cents": mtd_spend,
                    "plan": tenant.plan,
                    "calculated_at": datetime.now(UTC).isoformat(),
                }
                rollups.append(rollup)

                # Update tenant usage metrics. settings is plain JSONB with no
                # mutation tracking, so assign a new dict: an in-place change
                # to the loaded dict would never be written.
                tenant.settings = {
                    **(tenant.settings or {}),
                    "last_usage_rollup": rollup,
                }

            except (ValueError, TypeError, KeyError) as e:
                logger.error(f"Usage rollup failed for tenant {tenant.id}: {e}")

        db.commit()

    logger.info(f"Calculated usage for {len(rollups)} tenants")
    return {"rollups": len(rollups)}
