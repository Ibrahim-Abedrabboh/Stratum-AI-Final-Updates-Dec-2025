"""Attribution variance rollup: only measured GA4 data, runs for all tenants.

B-052: the rollup derived "GA4" revenue by multiplying platform revenue by a
fixed per-platform factor and stored the result as measured variance. That
variance feeds EMQ, which is 40% of signal health. Without a GA4
connection the task must write nothing, so EMQ falls back to its fail-closed ``noData`` path.
"""

import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture(autouse=True)
def _dispose_task_loop_connections():
    """The task runs via asyncio.run() on the app's global async engine; drop
    the connections it pooled under that finished loop."""
    yield
    from app.db.session import async_engine

    async_engine.sync_engine.dispose(close=False)


@pytest.fixture
def connected_tenant(sync_engine):
    day = date.today() - timedelta(days=1)
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Attr', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"attr-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        s.execute(
            text(
                "INSERT INTO tenant_platform_connection (id, tenant_id, platform, "
                "status, created_at, updated_at) VALUES (:id, :t, 'meta', "
                "'connected', now(), now())"
            ),
            {"id": uuid.uuid4(), "t": tenant_id},
        )
        campaign_id = s.execute(
            text(
                "INSERT INTO campaigns (tenant_id, platform, external_id, account_id, "
                "name, status, revenue_cents, conversions, created_at, updated_at) "
                "VALUES (:t, 'meta', :ext, 'act_1', 'Attr', 'active', 500000, 50, "
                "now(), now()) RETURNING id"
            ),
            {"t": tenant_id, "ext": uuid.uuid4().hex},
        ).scalar_one()
        s.execute(
            text(
                "INSERT INTO campaign_metrics (tenant_id, campaign_id, date, "
                "impressions, clicks, conversions, spend_cents, revenue_cents) "
                "VALUES (:t, :c, :d, 1000, 100, 10, 10000, 50000)"
            ),
            {"t": tenant_id, "c": campaign_id, "d": day},
        )
        s.commit()
    yield {"tenant_id": tenant_id, "day": day}
    with Session(sync_engine) as s:
        for table in (
            "fact_attribution_variance_daily",
            "campaign_metrics",
            "campaigns",
            "tenant_platform_connection",
        ):
            s.execute(
                text(f"DELETE FROM {table} WHERE tenant_id = :t"),  # nosec B608
                {"t": tenant_id},
            )
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def _variance_rows(sync_engine, tenant_id: int) -> int:
    with Session(sync_engine) as s:
        return s.execute(
            text(
                "SELECT count(*) FROM fact_attribution_variance_daily "
                "WHERE tenant_id = :t"
            ),
            {"t": tenant_id},
        ).scalar_one()


def test_rollup_for_all_tenants_runs(sync_engine, connected_tenant):
    from app.tasks.attribution_variance_rollup import attribution_variance_rollup

    result = attribution_variance_rollup.apply().get()

    assert result["status"] == "success"


def test_rollup_does_not_fabricate_ga4_numbers(sync_engine, connected_tenant):
    from app.tasks.attribution_variance_rollup import attribution_variance_rollup

    result = attribution_variance_rollup.apply(
        kwargs={
            "tenant_id": connected_tenant["tenant_id"],
            "target_date": connected_tenant["day"].isoformat(),
        }
    ).get()

    assert result["records_processed"] == 0
    assert result["skipped_no_ga4_source"] >= 1
    assert _variance_rows(sync_engine, connected_tenant["tenant_id"]) == 0


def test_rollup_warns_when_no_ga4_source(sync_engine, connected_tenant, caplog):
    """A run that skips everything must say why, not just report success."""
    import logging

    from app.tasks.attribution_variance_rollup import attribution_variance_rollup

    with caplog.at_level(
        logging.WARNING, logger="app.tasks.attribution_variance_rollup"
    ):
        attribution_variance_rollup.apply(
            kwargs={"tenant_id": connected_tenant["tenant_id"]}
        ).get()

    assert any("no GA4 source" in r.getMessage() for r in caplog.records)


@pytest.fixture
def ga4_connected(sync_engine, connected_tenant, monkeypatch):
    """The tenant with Google Analytics connected; Google's answers are faked."""
    from unittest.mock import AsyncMock

    from app.services.encryption import encrypt_token
    from app.services.ga4 import client as google

    tid = connected_tenant["tenant_id"]
    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO tenant_ga4_connections (tenant_id, status, "
                "refresh_token_encrypted, property_id) "
                "VALUES (:t, 'connected', :r, '123')"
            ),
            {"t": tid, "r": encrypt_token("rt", tid)},
        )
        s.commit()
    totals = AsyncMock(return_value={})
    monkeypatch.setattr(google, "access_token_from", AsyncMock(return_value="at"))
    monkeypatch.setattr(google, "paid_totals", totals)
    return {**connected_tenant, "totals": totals}


def _run(ga4_connected):
    from app.tasks.attribution_variance_rollup import attribution_variance_rollup

    return attribution_variance_rollup.apply(
        kwargs={
            "tenant_id": ga4_connected["tenant_id"],
            "target_date": ga4_connected["day"].isoformat(),
        }
    ).get()


def _one(sync_engine, table, tenant_id):
    with Session(sync_engine) as s:
        return (
            s.execute(
                text(f"SELECT * FROM {table} WHERE tenant_id = :t"),  # nosec B608
                {"t": tenant_id},
            )
            .mappings()
            .one()
        )


def test_measured_ga4_revenue_is_compared_and_updated(sync_engine, ga4_connected):
    from app.services.ga4.client import PlatformTotals

    ga4_connected["totals"].return_value = {"meta": PlatformTotals(400.0, 8)}
    assert _run(ga4_connected)["records_processed"] == 1

    # Late data arrives and the day is compared again.
    ga4_connected["totals"].return_value = {"meta": PlatformTotals(500.0, 10)}
    _run(ga4_connected)

    tid = ga4_connected["tenant_id"]
    row = _one(sync_engine, "fact_attribution_variance_daily", tid)
    assert (row["ga4_revenue"], row["platform_revenue"]) == (500.0, 500.0)
    assert row["status"] == "healthy"
    assert ga4_connected["totals"].await_args.args[3] == "USD"
    connection = _one(sync_engine, "tenant_ga4_connections", tid)
    assert connection["last_synced_date"] == ga4_connected["day"]


def test_revenue_ga4_does_not_see_is_a_full_mismatch(sync_engine, ga4_connected):
    from app.services.ga4.client import PlatformTotals

    ga4_connected["totals"].return_value = {"meta": PlatformTotals(0.0, 0)}
    _run(ga4_connected)

    row = _one(
        sync_engine, "fact_attribution_variance_daily", ga4_connected["tenant_id"]
    )
    assert row["revenue_delta_pct"] == 100.0
    assert row["status"] == "high_variance"


def test_a_platform_ga4_cannot_see_is_not_measured(sync_engine, ga4_connected):
    assert _run(ga4_connected)["records_processed"] == 0
    assert _variance_rows(sync_engine, ga4_connected["tenant_id"]) == 0


@pytest.mark.parametrize("refused", [True, False])
def test_a_google_failure_writes_nothing_and_is_recorded(
    sync_engine, ga4_connected, refused
):
    from app.services.ga4.client import GA4AccessError, GA4Error

    ga4_connected["totals"].side_effect = (
        GA4AccessError("property_not_accessible")
        if refused
        else GA4Error("google_unreachable")
    )

    result = _run(ga4_connected)

    assert result["status"] == "success"
    assert result["ga4_failures"] == 1
    tid = ga4_connected["tenant_id"]
    assert _variance_rows(sync_engine, tid) == 0
    connection = _one(sync_engine, "tenant_ga4_connections", tid)
    # Only a refusal needs the customer; an outage fixes itself tomorrow.
    assert connection["status"] == ("error" if refused else "connected")
    assert connection["last_error"]


def test_campaigns_in_several_currencies_are_not_compared(sync_engine, ga4_connected):
    tid = ga4_connected["tenant_id"]
    with Session(sync_engine) as s:
        other = s.execute(
            text(
                "INSERT INTO campaigns (tenant_id, platform, external_id, account_id, "
                "name, status, currency, created_at, updated_at) VALUES (:t, 'meta', "
                ":ext, 'act_2', 'KWD', 'active', 'KWD', now(), now()) RETURNING id"
            ),
            {"t": tid, "ext": uuid.uuid4().hex},
        ).scalar_one()
        s.execute(
            text(
                "INSERT INTO campaign_metrics (tenant_id, campaign_id, date, "
                "impressions, clicks, conversions, spend_cents, revenue_cents) "
                "VALUES (:t, :c, :d, 1, 1, 1, 1, 1)"
            ),
            {"t": tid, "c": other, "d": ga4_connected["day"]},
        )
        s.commit()

    assert _run(ga4_connected)["records_processed"] == 0
    ga4_connected["totals"].assert_not_awaited()


def test_the_nightly_run_waits_for_ga4_to_finish_a_day(ga4_connected):
    """Yesterday is still being processed, so it is not compared yet."""
    from app.tasks.attribution_variance_rollup import attribution_variance_rollup

    result = attribution_variance_rollup.apply(
        kwargs={"tenant_id": ga4_connected["tenant_id"]}
    ).get()

    assert date.fromisoformat(result["date"]) < ga4_connected["day"]
    ga4_connected["totals"].assert_not_awaited()
