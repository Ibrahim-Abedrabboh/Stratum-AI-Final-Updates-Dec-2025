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

logger = get_task_logger(__name__)


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.calculate_cost_allocation")
@with_distributed_lock(timeout=1800)
def calculate_cost_allocation():
    """
    Calculate cost allocation across campaigns and channels.
    Scheduled daily by Celery beat.
    """
    logger.info("Starting cost allocation calculation")

    with SyncSessionLocal() as db:
        tenants = (
            db.execute(select(Tenant).where(Tenant.is_deleted == False)).scalars().all()
        )

        allocations = []
        for tenant in tenants:
            # RLS: this iteration reads and writes this tenant only.
            set_current_tenant(tenant.id)
            try:
                # Get yesterday's metrics
                yesterday = (datetime.now(UTC) - timedelta(days=1)).date()

                metrics = (
                    db.execute(
                        select(CampaignMetric).where(
                            CampaignMetric.tenant_id == tenant.id,
                            CampaignMetric.date == yesterday,
                        )
                    )
                    .scalars()
                    .all()
                )

                # Calculate totals by platform
                platform_totals = {}
                for metric in metrics:
                    campaign = db.execute(
                        select(Campaign).where(Campaign.id == metric.campaign_id)
                    ).scalar_one_or_none()
                    if campaign:
                        platform = campaign.platform
                        if platform not in platform_totals:
                            platform_totals[platform] = {
                                "spend_cents": 0,
                                "revenue_cents": 0,
                                "conversions": 0,
                            }
                        platform_totals[platform]["spend_cents"] += (
                            metric.spend_cents or 0
                        )
                        platform_totals[platform]["revenue_cents"] += (
                            metric.revenue_cents or 0
                        )
                        platform_totals[platform]["conversions"] += (
                            metric.conversions or 0
                        )

                allocations.append(
                    {
                        "tenant_id": tenant.id,
                        "date": str(yesterday),
                        "platforms": platform_totals,
                    }
                )

            except (ValueError, TypeError, KeyError) as e:
                logger.error(f"Cost allocation failed for tenant {tenant.id}: {e}")

    logger.info(f"Calculated allocations for {len(allocations)} tenants")
    return {"allocations": len(allocations)}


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
