# =============================================================================
# Stratum AI - Data Synchronization Tasks
# =============================================================================
"""
Background tasks for syncing campaign data from ad platforms.

Security: Beat-scheduled tasks use distributed locks to prevent
duplicate execution across multiple Celery workers.
"""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Any

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import select

from app.core.config import settings
from app.db.session import SyncSessionLocal
from app.db.tenant_context import set_current_tenant
from app.models import Campaign, CampaignMetric, Tenant
from app.workers.locks import with_distributed_lock
from app.workers.tasks.helpers import _get_redis_client, publish_event

logger = get_task_logger(__name__)

# Platforms PlatformSyncOrchestrator can pull live data for.
LIVE_SYNC_PLATFORMS = ("meta", "tiktok", "snapchat")

# How long a single-campaign sync hand-off suppresses further hand-offs for
# the same tenant and platform.
PLATFORM_HANDOFF_TTL_SECONDS = 300


def _run_async(coro, timeout_seconds: int = 300):
    """Run an async coroutine from a synchronous Celery task with a timeout.

    ``asyncio.run`` creates a fresh event loop and closes it on the way out,
    but the async engine's pool is module-level and outlives it. Both ends of
    that mismatch have to be handled or the worker leaks Postgres sessions:

    - Entering, connections pooled under the *previous* task's now-closed loop
      must be discarded, or this task fails with "got Future attached to a
      different loop".
    - Leaving, connections opened under *this* loop must be closed while the
      loop is still alive. Otherwise ``asyncio.run`` tears the loop down under
      live asyncpg sockets, which never send a termination: pgbouncer logs
      ``client unexpected eof`` and Postgres keeps the session forever as
      ``idle in transaction``. That is only visible when a transaction happens
      to be open at teardown — the timeout path below, since
      ``sync_platform`` holds its transaction across external ad-platform
      calls — so it leaks a couple of pool slots an hour rather than all at
      once, and takes the product down about a day after a deploy.

    The disposal therefore runs in a ``finally``: a task that times out or
    raises is exactly the one holding an open transaction.
    """
    from app.db import session as db_session

    async def _runner():
        await db_session.dispose_stale_async_pool()
        try:
            return await asyncio.wait_for(coro, timeout=timeout_seconds)
        finally:
            await db_session.async_engine.dispose()

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        # No event loop running in this thread — asyncio.run owns the loop
        # lifecycle, so this is where the pool hygiene above belongs.
        return asyncio.run(_runner())
    # Reuse existing loop (e.g., nested async calls). The caller owns the loop
    # and its pooled connections, so do NOT dispose the shared engine here.
    return loop.run_until_complete(asyncio.wait_for(coro, timeout=timeout_seconds))


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=600,
    max_retries=3,
)
def sync_campaign_data(self, tenant_id: int, campaign_id: int):
    """
    Sync data for a specific campaign from its ad platform.

    Idempotent: Safe to retry without side effects.
    """
    logger.info(f"Syncing campaign {campaign_id} for tenant {tenant_id}")

    with SyncSessionLocal() as db:
        campaign = db.execute(
            select(Campaign).where(
                Campaign.id == campaign_id,
                Campaign.tenant_id == tenant_id,
            )
        ).scalar_one_or_none()

        if not campaign:
            logger.warning(f"Campaign {campaign_id} not found")
            return {"status": "not_found"}

        if not settings.use_mock_ad_data:
            # Live data is pulled per tenant and platform by the orchestrator;
            # there is no single-campaign live sync. Hand off to that sync and
            # report it as handed off, not as done.
            platform = getattr(campaign.platform, "value", campaign.platform)
            if platform not in LIVE_SYNC_PLATFORMS:
                logger.warning(
                    f"No live sync for platform {platform} (campaign {campaign_id})"
                )
                return {
                    "status": "unsupported_platform",
                    "campaign_id": campaign_id,
                    "platform": platform,
                }
            # One hand-off per tenant and platform at a time: repeated
            # clicks must not stack full platform syncs (and API quota).
            handoff_key = f"sync:platform-handoff:{tenant_id}:{platform}"
            if not _get_redis_client().set(
                handoff_key, "1", nx=True, ex=PLATFORM_HANDOFF_TTL_SECONDS
            ):
                return {
                    "status": "already_queued",
                    "campaign_id": campaign_id,
                    "platform": platform,
                }
            try:
                sync_platform_campaigns.delay(tenant_id, platform)
            except Exception:
                # Nothing was queued: release the key so a retry can hand off.
                _get_redis_client().delete(handoff_key)
                raise
            return {
                "status": "delegated",
                "campaign_id": campaign_id,
                "platform": platform,
            }

        try:
            # Mock mode: generated data for development
            if settings.use_mock_ad_data:
                from app.services.mock_client import MockAdNetwork, MockAdNetworkManager

                manager = MockAdNetworkManager(tenant_id)
                network = MockAdNetwork(seed=tenant_id)

                end_date = datetime.now(UTC).date()
                start_date = campaign.start_date or (end_date - timedelta(days=30))

                time_series = network.generate_time_series(
                    campaign.external_id,
                    start_date,
                    end_date,
                    campaign.__dict__,
                )

                # Update daily metrics
                for day_data in time_series:
                    existing = db.execute(
                        select(CampaignMetric).where(
                            CampaignMetric.campaign_id == campaign_id,
                            CampaignMetric.date == day_data["date"],
                        )
                    ).scalar_one_or_none()

                    if existing:
                        for key, value in day_data.items():
                            if key != "date" and hasattr(existing, key):
                                setattr(existing, key, value)
                    else:
                        metric = CampaignMetric(
                            tenant_id=tenant_id,
                            campaign_id=campaign_id,
                            date=day_data["date"],
                            impressions=day_data["impressions"],
                            clicks=day_data["clicks"],
                            conversions=day_data["conversions"],
                            spend_cents=day_data["spend_cents"],
                            revenue_cents=day_data["revenue_cents"],
                            video_views=day_data.get("video_views"),
                            video_completions=day_data.get("video_completions"),
                        )
                        db.add(metric)

                # Update campaign aggregates
                campaign.calculate_metrics()
                campaign.last_synced_at = datetime.now(UTC)
                campaign.sync_error = None

            db.commit()

            # Publish real-time event
            publish_event(
                tenant_id,
                "sync_complete",
                {
                    "campaign_id": campaign_id,
                    "campaign_name": campaign.name,
                },
            )

            logger.info(f"Campaign {campaign_id} synced successfully")
            return {"status": "success", "campaign_id": campaign_id}

        except Exception as e:
            campaign.sync_error = str(e)
            db.commit()
            raise


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=600,
    max_retries=2,
)
def sync_platform_campaigns(self, tenant_id: int, platform: str):
    """
    Sync all campaigns for a tenant+platform using the real orchestrator.

    This calls the async PlatformSyncOrchestrator which handles token
    management, API calls, and campaign/metric upserts.
    """
    from app.base_models import AdPlatform
    from app.db.session import async_session_context
    from app.services.sync.orchestrator import PlatformSyncOrchestrator

    logger.info(f"Syncing {platform} campaigns for tenant {tenant_id}")

    async def _do_sync():
        async with async_session_context() as db:
            orchestrator = PlatformSyncOrchestrator(db)
            return await orchestrator.sync_platform(
                tenant_id=tenant_id,
                platform=AdPlatform(platform),
            )

    result = _run_async(_do_sync())

    if result.errors:
        logger.warning(
            f"Sync {platform} tenant {tenant_id}: "
            f"{result.campaigns_synced} campaigns, {result.metrics_upserted} metrics, "
            f"{len(result.errors)} errors: {result.errors}"
        )
    else:
        logger.info(
            f"Sync {platform} tenant {tenant_id}: "
            f"{result.campaigns_synced} campaigns, {result.metrics_upserted} metrics "
            f"in {result.duration_seconds}s"
        )

    return {
        "status": "success" if not result.errors else "partial",
        "platform": platform,
        "tenant_id": tenant_id,
        "campaigns_synced": result.campaigns_synced,
        "metrics_upserted": result.metrics_upserted,
        "errors": result.errors,
    }


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.sync_all_campaigns")
@with_distributed_lock(timeout=3600)  # 1 hour lock timeout
def sync_all_campaigns():
    """
    Sync all active campaigns across all tenants.
    Scheduled hourly by Celery beat.

    Uses distributed lock to prevent duplicate execution across workers.

    When use_mock_ad_data is True, dispatches per-campaign mock sync tasks.
    When False, dispatches per-tenant+platform orchestrator sync tasks
    that call real ad platform APIs.
    """
    logger.info("Starting sync for all campaigns")

    with SyncSessionLocal() as db:
        tenant_ids = (
            db.execute(select(Tenant.id).where(Tenant.is_deleted == False))
            .scalars()
            .all()
        )

        task_count = 0
        for tid in tenant_ids:
            # RLS: this iteration reads and writes this tenant only.
            set_current_tenant(tid)
            task_count += _queue_tenant_sync(db, tid)

    mode = "mock campaign" if settings.use_mock_ad_data else "platform"
    logger.info(f"Queued {task_count} {mode} sync tasks")
    return {"tasks_queued": task_count}


def _queue_tenant_sync(db: Any, tenant_id: int) -> int:
    """Queue the sync work for one tenant and return how many tasks it queued.

    Mock mode syncs each campaign with generated data; real mode runs the
    orchestrator once per tenant and platform.
    """
    task_count = 0
    if settings.use_mock_ad_data:
        campaign_ids = (
            db.execute(
                select(Campaign.id).where(
                    Campaign.tenant_id == tenant_id,
                    Campaign.is_deleted == False,
                )
            )
            .scalars()
            .all()
        )
        for cid in campaign_ids:
            sync_campaign_data.delay(tenant_id, cid)
            task_count += 1
        db.expire_all()
    else:
        for platform in LIVE_SYNC_PLATFORMS:
            sync_platform_campaigns.delay(tenant_id, platform)
            task_count += 1
    return task_count


@shared_task(name="app.workers.tasks.sync_tenant_campaigns")
def sync_tenant_campaigns(tenant_id: int) -> dict[str, int]:
    """Sync one tenant's campaigns: the manual "sync all" a tenant user triggers.

    The platform-wide sync_all_campaigns stays on the Celery beat schedule;
    an API caller can only ever queue work for its own tenant (B-048).
    """
    if settings.use_mock_ad_data:
        with SyncSessionLocal() as db:
            task_count = _queue_tenant_sync(db, tenant_id)
    else:
        task_count = _queue_tenant_sync(None, tenant_id)
    logger.info(f"Queued {task_count} sync tasks for tenant {tenant_id}")
    return {"tenant_id": tenant_id, "tasks_queued": task_count}
