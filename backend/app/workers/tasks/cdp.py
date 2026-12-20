# =============================================================================
# Stratum AI - CDP (Customer Data Platform) Tasks
# =============================================================================
"""
Background task for CDP computed traits.

The segment, RFM and funnel tasks that used to live here filtered on a
nonexistent CDPProfile.is_deleted column, were never scheduled or called,
and were removed (B-080); the CDP API runs its own services for those.
"""

from datetime import UTC, datetime
from typing import Any, Optional

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import func, select

from app.db.session import SyncSessionLocal
from app.db.tenant_context import set_current_tenant
from app.workers.locks import with_distributed_lock
from app.workers.tasks.helpers import publish_event

logger = get_task_logger(__name__)

# Chunk size for paginated profile processing to limit memory usage
CHUNK_SIZE = 500

# Upper bound for one tenant's trait run (pages are committed as they finish).
CDP_TRAITS_TIMEOUT_SECONDS = 1800


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    max_retries=2,
    # Override the app-wide 540s/600s limits, which would kill a large
    # tenant's run (and each retry) well before its own budget.
    soft_time_limit=CDP_TRAITS_TIMEOUT_SECONDS + 60,
    time_limit=CDP_TRAITS_TIMEOUT_SECONDS + 120,
)
def compute_cdp_traits(self, tenant_id: int, trait_id: Optional[str] = None):
    """
    Compute computed traits for a tenant's CDP profiles from their events.

    Runs the same ComputedTraitsService the CDP API uses, so count, sum and
    the other trait types are calculated from cdp_events.

    Args:
        tenant_id: Tenant ID for isolation
        trait_id: Optional specific trait to compute (all active if None)
    """
    from uuid import UUID

    from app.db.session import async_session_context
    from app.services.cdp.computed_traits_service import ComputedTraitsService
    from app.workers.tasks.sync import _run_async

    logger.info(f"Computing CDP traits for tenant {tenant_id}")

    async def _compute() -> dict[str, Any]:
        async with async_session_context() as db:
            service = ComputedTraitsService(db, tenant_id)
            traits, _ = await service.list_traits(active_only=True)
            if trait_id is not None and not any(
                str(t.id) == str(trait_id) for t in traits
            ):
                return {"status": "trait_not_found", "trait_id": trait_id}
            if not traits:
                return {"status": "no_traits"}
            # Commit per page so a large tenant keeps its progress.
            processed, errors = await service.compute_traits_batch(
                trait_id=UUID(trait_id) if trait_id else None,
                commit_each_batch=True,
            )
            await db.commit()
            return {
                "status": "partial" if errors else "success",
                "profiles_processed": processed,
                "errors": errors,
            }

    result = _run_async(_compute(), timeout_seconds=CDP_TRAITS_TIMEOUT_SECONDS)
    logger.info(f"CDP traits for tenant {tenant_id}: {result}")
    return result
