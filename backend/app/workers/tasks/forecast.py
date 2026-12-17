# =============================================================================
# Stratum AI - Forecasting Tasks
# =============================================================================
"""
Background tasks for ML-based forecasting and predictions.
"""

from typing import Optional

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import select

from app.db.session import SyncSessionLocal
from app.db.tenant_context import set_current_tenant
from app.models import Campaign, Tenant
from app.workers.locks import with_distributed_lock
from app.workers.tasks.helpers import disabled_placeholder_task

logger = get_task_logger(__name__)


@shared_task
def generate_forecast(tenant_id: int, campaign_ids: Optional[list[int]] = None):
    """Disabled placeholder (B-079).

    It imported a PacingForecaster that does not exist and discarded every
    result, returning only a count.
    """
    disabled_placeholder_task(
        "generate_forecast", "forecasts are not stored anywhere yet"
    )


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.generate_daily_forecasts")
def generate_daily_forecasts():
    """Disabled placeholder (B-079), removed from the beat schedule."""
    disabled_placeholder_task(
        "generate_daily_forecasts", "forecasts are not stored anywhere yet"
    )
