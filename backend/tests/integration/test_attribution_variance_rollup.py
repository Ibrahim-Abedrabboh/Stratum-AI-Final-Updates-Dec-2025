"""Attribution variance rollup: no fabricated GA4 data, runs for all tenants.

B-052: the rollup derived "GA4" revenue by multiplying platform revenue by a
fixed per-platform factor and stored the result as measured variance. That
variance feeds EMQ, which is 40% of signal health. With no GA4 collector the
task must write nothing, so EMQ falls back to its fail-closed ``noData`` path.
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
