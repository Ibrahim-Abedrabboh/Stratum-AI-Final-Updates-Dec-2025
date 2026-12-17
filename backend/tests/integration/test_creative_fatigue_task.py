"""The daily creative fatigue task scores every live asset.

B-052: the task filtered on a nonexistent CreativeAsset.is_active column and
imported a nonexistent calculate_fatigue_score, so it crashed every night
and no asset was ever scored.
"""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def assets(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Fatigue', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"fat-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()

        def add(name: str, times_used: int, days: int, ctr: float, fatigue: float):
            return s.execute(
                text(
                    "INSERT INTO creative_assets (tenant_id, name, asset_type, "
                    "file_url, tags, impressions, clicks, ctr, fatigue_score, "
                    "first_used_at, times_used, created_at, updated_at) VALUES "
                    "(:t, :n, 'image', 'https://cdn.example/a.png', '[]', 0, 0, "
                    ":ctr, :f, :first, :tu, now(), now()) RETURNING id"
                ),
                {
                    "t": tenant_id,
                    "n": name,
                    "ctr": ctr,
                    "f": fatigue,
                    "first": datetime.now(UTC) - timedelta(days=days),
                    "tu": times_used,
                },
            ).scalar_one()

        # 5 uses -> 15; 10 days -> 5; CTR 2.0 -> 0  => 20
        fresh = add("Fresh", 5, 10, 2.0, 0.0)
        # 10 uses -> 30; 60 days -> 30; CTR 0.5 -> 15  => 75 (crosses 70)
        worn = add("Worn", 10, 60, 0.5, 10.0)
        s.commit()
    yield {"tenant_id": tenant_id, "fresh": fresh, "worn": worn}
    with Session(sync_engine) as s:
        s.execute(
            text("DELETE FROM creative_assets WHERE tenant_id = :t"), {"t": tenant_id}
        )
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_fatigue_task_scores_assets_and_alerts_on_crossing(sync_engine, assets):
    from app.workers.tasks import creative as mod

    with patch.object(mod, "publish_event") as publish:
        result = mod.calculate_all_fatigue_scores.apply().get()

    assert result["updated"] >= 2
    with Session(sync_engine) as s:
        scores = dict(
            s.execute(
                text(
                    "SELECT id, fatigue_score FROM creative_assets "
                    "WHERE tenant_id = :t"
                ),
                {"t": assets["tenant_id"]},
            ).all()
        )
    assert scores[assets["fresh"]] == pytest.approx(20.0)
    assert scores[assets["worn"]] == pytest.approx(75.0)

    alerted = [
        c.args[2]["asset_id"]
        for c in publish.call_args_list
        if c.args[0] == assets["tenant_id"] and c.args[1] == "creative_fatigue_alert"
    ]
    assert alerted == [assets["worn"]]


def test_alert_is_sent_only_after_the_score_is_saved(sync_engine, assets):
    """If the commit failed after an alert went out, the next run would see
    the old score and alert again."""
    from app.workers.tasks import creative as mod

    saved_at_publish = []

    def _record(tenant_id, event, payload):
        if event == "creative_fatigue_alert" and tenant_id == assets["tenant_id"]:
            with Session(sync_engine) as s:
                saved_at_publish.append(
                    s.execute(
                        text("SELECT fatigue_score FROM creative_assets WHERE id = :i"),
                        {"i": payload["asset_id"]},
                    ).scalar_one()
                )

    with patch.object(mod, "publish_event", side_effect=_record):
        mod.calculate_all_fatigue_scores.apply().get()

    assert saved_at_publish == [pytest.approx(75.0)]


def test_one_bad_asset_does_not_stop_the_sweep(sync_engine, assets):
    from app.workers.tasks import creative as mod

    real = mod.asset_fatigue_score

    def _flaky(asset, now=None):
        if asset.id == assets["fresh"]:
            raise TypeError("bad stats")
        return real(asset, now=now)

    with (
        patch.object(mod, "publish_event"),
        patch.object(mod, "asset_fatigue_score", side_effect=_flaky),
    ):
        result = mod.calculate_all_fatigue_scores.apply().get()

    assert result["failed"] >= 1
    with Session(sync_engine) as s:
        worn = s.execute(
            text("SELECT fatigue_score FROM creative_assets WHERE id = :i"),
            {"i": assets["worn"]},
        ).scalar_one()
    assert worn == pytest.approx(75.0)


def test_alert_publish_failure_does_not_stop_the_sweep(sync_engine, assets):
    """A Redis outage while publishing must not abort later tenants; the
    failure is counted so it is visible."""
    from app.workers.tasks import creative as mod

    with patch.object(mod, "publish_event", side_effect=ConnectionError("redis")):
        result = mod.calculate_all_fatigue_scores.apply().get()

    assert result["alerts_failed"] >= 1
    with Session(sync_engine) as s:
        worn = s.execute(
            text("SELECT fatigue_score FROM creative_assets WHERE id = :i"),
            {"i": assets["worn"]},
        ).scalar_one()
    assert worn == pytest.approx(75.0)
