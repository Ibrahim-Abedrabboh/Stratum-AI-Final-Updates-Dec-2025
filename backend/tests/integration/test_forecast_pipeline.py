"""Nightly KPI rollup and stored forecasts (B-079).

ForecastingService reads daily_kpis, which nothing wrote, so every forecast
returned "insufficient_data" and nothing was ever stored. generate_forecast
now rolls campaign metrics into daily_kpis and stores 30-day forecasts.
"""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


def _today():
    """Evaluated per use: a module-level date goes stale when a run crosses
    midnight UTC between collection and execution."""
    return datetime.now(UTC).date()


@pytest.fixture(autouse=True)
def _dispose_task_loop_connections():
    """The task runs via asyncio.run() on the app's global async engine."""
    yield
    from app.db.session import async_engine

    async_engine.sync_engine.dispose(close=False)


def _tenant(s, label):
    return s.execute(
        text(
            "INSERT INTO tenants (name, slug, created_at, updated_at) "
            "VALUES (:n, :slug, now(), now()) RETURNING id"
        ),
        {"n": label, "slug": f"{label}-{uuid.uuid4().hex[:8]}"},
    ).scalar_one()


def _campaign_with_history(s, tenant_id, days):
    cid = s.execute(
        text(
            "INSERT INTO campaigns (tenant_id, platform, external_id, account_id, "
            "name, status, created_at, updated_at) VALUES (:t, 'meta', :ext, "
            "'act_1', 'Fc', 'active', now(), now()) RETURNING id"
        ),
        {"t": tenant_id, "ext": uuid.uuid4().hex},
    ).scalar_one()
    for back in range(1, days + 1):
        spend = 100 + (back % 7) * 10
        s.execute(
            text(
                "INSERT INTO campaign_metrics (tenant_id, campaign_id, date, "
                "impressions, clicks, conversions, spend_cents, revenue_cents) "
                "VALUES (:t, :c, :d, 1000, 50, 5, :sp, :rv)"
            ),
            {
                "t": tenant_id,
                "c": cid,
                "d": _today() - timedelta(days=back),
                "sp": spend * 100,
                "rv": spend * 250,
            },
        )
    return cid


@pytest.fixture
def tenants(sync_engine):
    with Session(sync_engine) as s:
        rich = _tenant(s, "fc-rich")
        _campaign_with_history(s, rich, 30)
        thin = _tenant(s, "fc-thin")
        _campaign_with_history(s, thin, 3)
        s.commit()
    yield {"rich": rich, "thin": thin}
    with Session(sync_engine) as s:
        for tid in (rich, thin):
            for table in ("forecasts", "daily_kpis", "campaign_metrics", "campaigns"):
                s.execute(
                    text(f"DELETE FROM {table} WHERE tenant_id = :t"),  # nosec B608
                    {"t": tid},
                )
            s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tid})
        s.commit()


def _count(sync_engine, sql, **params):
    with Session(sync_engine) as s:
        return s.execute(text(sql), params).scalar_one()


def test_rollup_and_forecasts_are_stored(sync_engine, tenants):
    from app.workers.tasks.forecast import generate_forecast

    result = generate_forecast.apply(args=(tenants["rich"],)).get()

    assert result["kpi_rows"] > 0
    # 30 days x (all platforms + meta)
    assert (
        _count(
            sync_engine,
            "SELECT count(*) FROM daily_kpis WHERE tenant_id = :t "
            "AND platform IS NULL",
            t=tenants["rich"],
        )
        == 30
    )
    assert (
        _count(
            sync_engine,
            "SELECT count(*) FROM daily_kpis WHERE tenant_id = :t "
            "AND platform = 'meta'",
            t=tenants["rich"],
        )
        == 30
    )
    spend_rows = _count(
        sync_engine,
        "SELECT count(*) FROM forecasts WHERE tenant_id = :t AND metric_type = "
        "'spend' AND platform IS NULL AND forecast_date = :d",
        t=tenants["rich"],
        d=_today(),
    )
    assert spend_rows == 30
    assert result["forecasts_stored"] >= 4


def test_rerun_replaces_todays_forecasts(sync_engine, tenants):
    from app.workers.tasks.forecast import generate_forecast

    generate_forecast.apply(args=(tenants["rich"],)).get()
    first = _count(
        sync_engine,
        "SELECT count(*) FROM forecasts WHERE tenant_id = :t",
        t=tenants["rich"],
    )
    generate_forecast.apply(args=(tenants["rich"],)).get()
    second = _count(
        sync_engine,
        "SELECT count(*) FROM forecasts WHERE tenant_id = :t",
        t=tenants["rich"],
    )
    kpis = _count(
        sync_engine,
        "SELECT count(*) FROM daily_kpis WHERE tenant_id = :t",
        t=tenants["rich"],
    )
    assert first == second
    assert kpis == 60


def test_forecasts_older_than_retention_are_deleted(sync_engine, tenants):
    from app.workers.tasks.forecast import generate_forecast

    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO forecasts (id, tenant_id, forecast_date, "
                "forecast_for_date, forecast_type, metric_type, forecasted_value, "
                "model_type) VALUES (:id, :t, :d, :d, 'daily', 'spend', 1, 'old')"
            ),
            {
                "id": uuid.uuid4(),
                "t": tenants["rich"],
                "d": _today() - timedelta(days=100),
            },
        )
        s.commit()

    generate_forecast.apply(args=(tenants["rich"],)).get()

    assert (
        _count(
            sync_engine,
            "SELECT count(*) FROM forecasts WHERE tenant_id = :t AND model_type = 'old'",
            t=tenants["rich"],
        )
        == 0
    )


def test_prune_keeps_other_forecast_types(sync_engine, tenants):
    """Retention applies to the daily forecasts this pipeline stores."""
    from app.workers.tasks.forecast import generate_forecast

    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO forecasts (id, tenant_id, forecast_date, "
                "forecast_for_date, forecast_type, metric_type, forecasted_value, "
                "model_type) VALUES (:id, :t, :d, :d, 'eom', 'spend', 1, 'keep')"
            ),
            {
                "id": uuid.uuid4(),
                "t": tenants["rich"],
                "d": _today() - timedelta(days=100),
            },
        )
        s.commit()

    generate_forecast.apply(args=(tenants["rich"],)).get()

    assert (
        _count(
            sync_engine,
            "SELECT count(*) FROM forecasts WHERE tenant_id = :t AND model_type = 'keep'",
            t=tenants["rich"],
        )
        == 1
    )


def _insert_forecast(
    sync_engine, tenant_id, generated_on, for_day, value, metric="spend"
):
    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO forecasts (id, tenant_id, forecast_date, "
                "forecast_for_date, forecast_type, metric_type, forecasted_value, "
                "model_type) VALUES (:id, :t, :g, :d, 'daily', :m, :v, 'ewma_dow')"
            ),
            {
                "id": uuid.uuid4(),
                "t": tenant_id,
                "g": generated_on,
                "d": for_day,
                "m": metric,
                "v": value,
            },
        )
        s.commit()


def _scored(sync_engine, tenant_id, generated_on, for_day, metric="spend"):
    with Session(sync_engine) as s:
        return s.execute(
            text(
                "SELECT actual_value, error, error_pct, mape FROM forecasts "
                "WHERE tenant_id = :t AND forecast_for_date = :d "
                "AND forecast_date = :g AND metric_type = :m"
            ),
            {"t": tenant_id, "d": for_day, "g": generated_on, "m": metric},
        ).one()


def test_next_day_forecasts_get_their_actuals(sync_engine, tenants):
    """B-084: a forecast for the day it was generated (next-day forecast,
    made at 05:00 from data through yesterday) is measured once that day's
    actuals exist: actual, error, error % and absolute % error."""
    from app.workers.tasks.forecast import generate_forecast

    day = _today() - timedelta(days=2)
    _insert_forecast(sync_engine, tenants["rich"], day, day, 100)
    with Session(sync_engine) as s:
        actual_spend = float(
            s.execute(
                text(
                    "SELECT sum(spend_cents) / 100.0 FROM campaign_metrics "
                    "WHERE tenant_id = :t AND date = :d"
                ),
                {"t": tenants["rich"], "d": day},
            ).scalar_one()
        )

    generate_forecast.apply(args=(tenants["rich"],)).get()

    actual, error, error_pct, mape = _scored(sync_engine, tenants["rich"], day, day)
    assert actual == pytest.approx(actual_spend)
    assert error == pytest.approx(actual_spend - 100)
    assert error_pct == pytest.approx((actual_spend - 100) / actual_spend * 100)
    assert mape == pytest.approx(min(100.0, abs(error_pct)))


def test_longer_lead_forecasts_are_not_scored(sync_engine, tenants):
    """Accuracy is next-day accuracy; forecasts made days ahead are left
    unscored rather than blended in (review follow-up)."""
    from app.workers.tasks.forecast import generate_forecast

    day = _today() - timedelta(days=2)
    _insert_forecast(sync_engine, tenants["rich"], day - timedelta(days=5), day, 100)

    generate_forecast.apply(args=(tenants["rich"],)).get()

    assert _scored(sync_engine, tenants["rich"], day - timedelta(days=5), day) == (
        None,
        None,
        None,
        None,
    )


def test_zero_actual_counts_as_a_full_miss(sync_engine, tenants):
    """A non-zero forecast for a day with zero actual is a 100% miss, not
    skipped (it used to be left out of the accuracy average)."""
    from app.workers.tasks.forecast import generate_forecast

    day = _today() - timedelta(days=40)  # inside the rollup window, no metrics
    with Session(sync_engine) as s:
        cid = s.execute(
            text("SELECT id FROM campaigns WHERE tenant_id = :t LIMIT 1"),
            {"t": tenants["rich"]},
        ).scalar_one()
        s.execute(
            text(
                "INSERT INTO campaign_metrics (tenant_id, campaign_id, date, "
                "impressions, clicks, conversions, spend_cents, revenue_cents) "
                "VALUES (:t, :c, :d, 100, 5, 0, 1000, 0)"
            ),
            {"t": tenants["rich"], "c": cid, "d": day},
        )
        s.commit()
    _insert_forecast(sync_engine, tenants["rich"], day, day, 5, metric="conversions")

    generate_forecast.apply(args=(tenants["rich"],)).get()

    actual, error, error_pct, mape = _scored(
        sync_engine, tenants["rich"], day, day, metric="conversions"
    )
    assert actual == 0
    assert error == -5
    assert error_pct is None
    assert mape == 100


def test_thin_history_stores_no_forecast(sync_engine, tenants):
    from app.workers.tasks.forecast import generate_forecast

    result = generate_forecast.apply(args=(tenants["thin"],)).get()

    assert result["forecasts_stored"] == 0
    assert result["insufficient_data"] > 0
    assert (
        _count(
            sync_engine,
            "SELECT count(*) FROM forecasts WHERE tenant_id = :t",
            t=tenants["thin"],
        )
        == 0
    )


def test_daily_run_fans_out_per_tenant(sync_engine, tenants):
    from app.workers.tasks import forecast

    with patch.object(forecast.generate_forecast, "delay") as delay:
        forecast.generate_daily_forecasts.apply().get()

    dispatched = {c.args[0] for c in delay.call_args_list}
    assert {tenants["rich"], tenants["thin"]} <= dispatched


def test_daily_forecasts_are_scheduled():
    from app.workers.celery_app import celery_app

    tasks = {e["task"] for e in celery_app.conf.beat_schedule.values()}
    assert "app.workers.tasks.generate_daily_forecasts" in tasks


def test_nightly_rollup_covers_a_year_for_daily_kpis(sync_engine):
    """GET /pacing/kpis/daily allows a 366-day range; the nightly run must
    roll up that far, not just the forecaster's 60-day window."""
    from app.workers.tasks.forecast import generate_forecast

    days_back = (200, 365, 400)
    with Session(sync_engine) as s:
        tid = _tenant(s, "fc-year")
        cid = _campaign_with_history(s, tid, 0)
        for back in days_back:
            s.execute(
                text(
                    "INSERT INTO campaign_metrics (tenant_id, campaign_id, date, "
                    "impressions, clicks, conversions, spend_cents, revenue_cents) "
                    "VALUES (:t, :c, :d, 1000, 50, 5, 10000, 25000)"
                ),
                {"t": tid, "c": cid, "d": _today() - timedelta(days=back)},
            )
        s.commit()
    try:
        generate_forecast.apply(args=(tid,)).get()

        def has_row(back):
            return _count(
                sync_engine,
                "SELECT count(*) FROM daily_kpis WHERE tenant_id = :t "
                "AND platform IS NULL AND date = :d",
                t=tid,
                d=_today() - timedelta(days=back),
            )

        assert has_row(200) == 1
        assert has_row(365) == 1
        assert has_row(400) == 0
    finally:
        with Session(sync_engine) as s:
            for table in ("forecasts", "daily_kpis", "campaign_metrics", "campaigns"):
                s.execute(
                    text(f"DELETE FROM {table} WHERE tenant_id = :t"),  # nosec B608
                    {"t": tid},
                )
            s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tid})
            s.commit()
