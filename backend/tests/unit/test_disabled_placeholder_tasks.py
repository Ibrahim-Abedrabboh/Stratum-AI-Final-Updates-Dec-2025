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
    "app.workers.tasks.calculate_cost_allocation",
}


def _scheduled_tasks() -> set[str]:
    return {entry["task"] for entry in celery_app.conf.beat_schedule.values()}


def test_placeholder_tasks_are_not_scheduled():
    assert not (REMOVED_FROM_BEAT & _scheduled_tasks())


def test_prediction_fan_out_stays_scheduled_for_roas_alerts():
    assert "app.workers.tasks.run_all_tenant_predictions" in _scheduled_tasks()


def _disabled_tasks():
    from app.workers.tasks import billing, cms, forecast, ml, scores

    return [
        (scores.calculate_daily_scores, ()),
        (forecast.generate_daily_forecasts, ()),
        (forecast.generate_forecast, (1,)),
        (ml.run_live_predictions, (1,)),
        (billing.calculate_cost_allocation, ()),
        (cms.publish_scheduled_cms_posts, ()),
        (cms.publish_cms_post, ("00000000-0000-0000-0000-000000000000",)),
        (cms.create_cms_post_version, ("00000000-0000-0000-0000-000000000000", 1)),
    ]


@pytest.mark.parametrize("index", range(8))
def test_disabled_task_raises(index):
    task, args = _disabled_tasks()[index]
    result = task.apply(args=args)
    with pytest.raises(NotImplementedError, match="B-079"):
        result.get()
