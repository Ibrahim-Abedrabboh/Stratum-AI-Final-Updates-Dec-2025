"""compute_cdp_traits gets a Celery time limit that fits its own budget.

The app-wide limits (task_soft_time_limit=540, task_time_limit=600) would
otherwise kill a large tenant's run long before CDP_TRAITS_TIMEOUT_SECONDS,
and every retry would be killed at the same point.
"""

from app.workers.tasks.cdp import CDP_TRAITS_TIMEOUT_SECONDS, compute_cdp_traits


def test_soft_limit_exceeds_the_run_budget():
    assert compute_cdp_traits.soft_time_limit is not None
    assert compute_cdp_traits.soft_time_limit > CDP_TRAITS_TIMEOUT_SECONDS


def test_hard_limit_exceeds_the_soft_limit():
    assert compute_cdp_traits.time_limit > compute_cdp_traits.soft_time_limit
