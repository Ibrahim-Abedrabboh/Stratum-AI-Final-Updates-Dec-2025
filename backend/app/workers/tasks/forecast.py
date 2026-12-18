# =============================================================================
# Stratum AI - Forecasting Tasks
# =============================================================================
"""
Nightly KPI rollup and stored forecasts (B-079).

``generate_daily_forecasts`` fans out one ``generate_forecast`` per live
tenant. Each rolls campaign metrics into ``daily_kpis``, stores 30-day
forecasts for the main metrics and prunes old ones (see
``app.services.pacing.forecast_pipeline``).
"""

from typing import Any

from celery import shared_task
from celery.utils.log import get_task_logger

from app.db.auth_lookup import live_tenant_ids_sync
from app.db.session import SyncSessionLocal
from app.workers.locks import with_distributed_lock

logger = get_task_logger(__name__)


@shared_task(
    name="app.workers.tasks.generate_forecast",
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=2,
)
def generate_forecast(self, tenant_id: int) -> dict[str, Any]:
    """Roll up KPIs and store forecasts for one tenant.

    Idempotent: a re-run replaces that day's KPI rows and forecasts. The
    tenant_id argument scopes the task for RLS (task_prerun hook).
    """
    from app.db.session import async_session_context
    from app.services.pacing.forecast_pipeline import run_tenant_forecasts
    from app.workers.tasks.sync import _run_async

    async def _run() -> dict[str, Any]:
        async with async_session_context() as db:
            result = await run_tenant_forecasts(db, tenant_id)
            await db.commit()
            return result

    result = _run_async(_run())
    logger.info(f"Forecasts for tenant {tenant_id}: {result}")
    return {"tenant_id": tenant_id, **result}


# Explicit name: the beat schedule references this exact task name.
@shared_task(name="app.workers.tasks.generate_daily_forecasts")
@with_distributed_lock(timeout=1800)
def generate_daily_forecasts() -> dict[str, int]:
    """Queue ``generate_forecast`` for every live tenant (nightly)."""
    with SyncSessionLocal() as db:
        # The tenants table has no RLS, so listing needs no scope.
        tenant_ids = live_tenant_ids_sync(db)

    for tenant_id in tenant_ids:
        generate_forecast.delay(tenant_id)

    logger.info(f"Queued forecasts for {len(tenant_ids)} tenants")
    return {"tasks_queued": len(tenant_ids)}
