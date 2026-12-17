"""compute_cdp_traits computes count and sum traits from real CDP events.

B-052: the task read a nonexistent CDPProfile.is_deleted column and a
nonexistent trait.formula, and its count/sum branches returned a hard-coded
0. It now runs ComputedTraitsService. That service also changed the loaded
computed_traits dict in place (plain JSONB, no mutation tracking), so a
recompute on a profile that already had traits was never saved.
"""

import json
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture(autouse=True)
def _dispose_task_loop_connections():
    """The task runs via asyncio.run() on the app's global async engine."""
    yield
    from app.db.session import async_engine

    async_engine.sync_engine.dispose(close=False)


@pytest.fixture
def cdp(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('CDP', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"cdp-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        profile_id = s.execute(
            text(
                "INSERT INTO cdp_profiles (tenant_id, computed_traits) "
                "VALUES (:t, CAST(:ct AS jsonb)) RETURNING id"
            ),
            {"t": tenant_id, "ct": json.dumps({"legacy": 1})},
        ).scalar_one()
        for total in (10.0, 32.5):
            s.execute(
                text(
                    "INSERT INTO cdp_events (tenant_id, profile_id, event_name, "
                    "event_time, properties) VALUES (:t, :p, 'Purchase', :at, "
                    "CAST(:props AS jsonb))"
                ),
                {
                    "t": tenant_id,
                    "p": profile_id,
                    "at": datetime.now(UTC) - timedelta(days=1),
                    "props": json.dumps({"total": total}),
                },
            )
        for name, trait_type in (("purchases", "count"), ("revenue", "sum")):
            s.execute(
                text(
                    "INSERT INTO cdp_computed_traits (tenant_id, name, display_name, "
                    "trait_type, source_config) VALUES (:t, :n, :n, :tt, "
                    "CAST(:cfg AS jsonb))"
                ),
                {
                    "t": tenant_id,
                    "n": name,
                    "tt": trait_type,
                    "cfg": json.dumps({"event_name": "Purchase", "property": "total"}),
                },
            )
        s.commit()
    yield {"tenant_id": tenant_id, "profile_id": profile_id}
    with Session(sync_engine) as s:
        for table in ("cdp_events", "cdp_computed_traits", "cdp_profiles"):
            s.execute(
                text(f"DELETE FROM {table} WHERE tenant_id = :t"),  # nosec B608
                {"t": tenant_id},
            )
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_count_and_sum_traits_come_from_events_and_are_saved(sync_engine, cdp):
    from app.workers.tasks.cdp import compute_cdp_traits

    result = compute_cdp_traits.apply(args=(cdp["tenant_id"],)).get()

    assert result["status"] == "success"
    assert result["profiles_processed"] == 1
    assert result["errors"] == 0
    with Session(sync_engine) as s:
        traits = s.execute(
            text("SELECT computed_traits FROM cdp_profiles WHERE id = :p"),
            {"p": cdp["profile_id"]},
        ).scalar_one()
    assert traits["purchases"] == 2
    assert traits["revenue"] == pytest.approx(42.5)
    assert traits["legacy"] == 1


def _add_trait(sync_engine, tenant_id: int, name: str, trait_type: str, prop: str):
    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO cdp_computed_traits (tenant_id, name, display_name, "
                "trait_type, source_config) VALUES (:t, :n, :n, :tt, "
                "CAST(:cfg AS jsonb))"
            ),
            {
                "t": tenant_id,
                "n": name,
                "tt": trait_type,
                "cfg": json.dumps({"event_name": "View", "property": prop}),
            },
        )
        s.commit()


def test_count_and_sum_are_exact_beyond_1000_events(sync_engine, cdp):
    """The service read at most 1000 events, so larger counts were capped."""
    from app.workers.tasks.cdp import compute_cdp_traits

    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO cdp_events (tenant_id, profile_id, event_name, "
                "event_time, properties) SELECT :t, :p, 'View', now() - "
                "make_interval(secs => g), jsonb_build_object('n', 1) "
                "FROM generate_series(1, 1500) AS g"
            ),
            {"t": cdp["tenant_id"], "p": cdp["profile_id"]},
        )
        s.commit()
    _add_trait(sync_engine, cdp["tenant_id"], "views", "count", "n")
    _add_trait(sync_engine, cdp["tenant_id"], "view_points", "sum", "n")

    compute_cdp_traits.apply(args=(cdp["tenant_id"],)).get()

    with Session(sync_engine) as s:
        traits = s.execute(
            text("SELECT computed_traits FROM cdp_profiles WHERE id = :p"),
            {"p": cdp["profile_id"]},
        ).scalar_one()
    assert traits["views"] == 1500
    assert traits["view_points"] == pytest.approx(1500)


def test_trait_failure_is_reported_not_counted_as_success(sync_engine, cdp):
    from app.workers.tasks.cdp import compute_cdp_traits

    with Session(sync_engine) as s:
        s.execute(
            text(
                "INSERT INTO cdp_events (tenant_id, profile_id, event_name, "
                "event_time, properties) VALUES (:t, :p, 'View', now(), "
                "CAST(:props AS jsonb))"
            ),
            {
                "t": cdp["tenant_id"],
                "p": cdp["profile_id"],
                "props": json.dumps({"score": "not-a-number"}),
            },
        )
        s.commit()
    _add_trait(sync_engine, cdp["tenant_id"], "avg_score", "average", "score")

    result = compute_cdp_traits.apply(args=(cdp["tenant_id"],)).get()

    assert result["status"] == "partial"
    assert result["errors"] >= 1


def test_unknown_trait_id_is_reported(sync_engine, cdp):
    from app.workers.tasks.cdp import compute_cdp_traits

    result = compute_cdp_traits.apply(args=(cdp["tenant_id"], str(uuid.uuid4()))).get()

    assert result["status"] == "trait_not_found"
