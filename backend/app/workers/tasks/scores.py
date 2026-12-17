# =============================================================================
# Stratum AI - Daily Scoring Tasks
# =============================================================================
"""
Background tasks for daily score calculations (scaling, health, etc.).
"""

from datetime import UTC, datetime

from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import select

from app.db.session import SyncSessionLocal
from app.db.tenant_context import set_current_tenant
from app.models import Campaign, Tenant
from app.workers.tasks.helpers import disabled_placeholder_task, publish_event

logger = get_task_logger(__name__)


# Explicit name: this module was split out of the old app/workers/tasks.py;
# without it the auto-generated name gains the submodule segment and the
# beat schedule's task reference silently dispatches to nothing.
@shared_task(name="app.workers.tasks.calculate_daily_scores")
def calculate_daily_scores():
    """Disabled placeholder (B-079), removed from the beat schedule.

    It called scoring functions that do not exist and wrote scaling, health
    and signal-health values to Campaign attributes that have no columns, so
    nothing was ever stored. Signal health for the trust gate comes from the
    signal-health daily rollup, not from this task.
    """
    disabled_placeholder_task(
        "calculate_daily_scores", "Campaign has no columns to store these scores"
    )
