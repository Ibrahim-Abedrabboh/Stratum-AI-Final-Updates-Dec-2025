"""Placeholder tasks are off the beat schedule and fail loudly if called.

B-052 / B-079: these tasks had no real implementation behind them. Each one
crashed or reported success while doing nothing. Until real versions exist
they must not be scheduled, and calling one must raise instead of pretending.
"""

import pytest

from app.workers.celery_app import celery_app

REMOVED_FROM_BEAT = {
    "app.workers.tasks.calculate_daily_scores",
    "app.workers.tasks.generate_daily_forecasts",
}


def _scheduled_tasks() -> set[str]:
    return {entry["task"] for entry in celery_app.conf.beat_schedule.values()}


def test_placeholder_tasks_are_not_scheduled():
    assert not (REMOVED_FROM_BEAT & _scheduled_tasks())


def test_prediction_fan_out_stays_scheduled_for_roas_alerts():
    assert "app.workers.tasks.run_all_tenant_predictions" in _scheduled_tasks()


# Tasks still disabled, by name -> (module, attribute, args). Each B-079
# step that builds or removes a task deletes its entry here.
DISABLED = {
    "calculate_daily_scores": ("scores", "calculate_daily_scores", ()),
    "generate_daily_forecasts": ("forecast", "generate_daily_forecasts", ()),
    "generate_forecast": ("forecast", "generate_forecast", (1,)),
    "run_live_predictions": ("ml", "run_live_predictions", (1,)),
}


@pytest.mark.parametrize("name", sorted(DISABLED))
def test_disabled_task_raises(name):
    import importlib

    module_name, attr, args = DISABLED[name]
    module = importlib.import_module(f"app.workers.tasks.{module_name}")
    result = getattr(module, attr).apply(args=args)
    with pytest.raises(NotImplementedError, match="B-079"):
        result.get()


def test_cost_allocation_task_is_removed():
    """B-079, owner decision: calculate_cost_allocation had no inputs or
    consumer, so it is deleted rather than built."""
    import app.workers.tasks as tasks_pkg
    from app.workers.tasks import billing

    assert not hasattr(billing, "calculate_cost_allocation")
    assert not hasattr(tasks_pkg, "calculate_cost_allocation")
    assert "app.workers.tasks.calculate_cost_allocation" not in celery_app.tasks


def test_unused_cms_placeholders_are_removed():
    """B-079: publish_cms_post and create_cms_post_version were never
    called (the CMS API publishes and versions posts) and are deleted;
    publish_scheduled_cms_posts is now a real, scheduled task."""
    from app.workers.tasks import cms

    assert not hasattr(cms, "publish_cms_post")
    assert not hasattr(cms, "create_cms_post_version")
