"""calculate_daily_scores stores nightly campaign scores (B-079).

Yesterday's CampaignMetric row is scored against the 7 days before it with
scaling_score, plus the 0-100 campaign health score, and stored in
fact_scaling_scores (one row per tenant, day and campaign).
"""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]

YESTERDAY = datetime.now(UTC).date() - timedelta(days=1)


@pytest.fixture
def scored_tenant(sync_engine):
    """A tenant with one campaign that has 7 baseline days + yesterday, and
    one campaign with too little history (2 baseline days)."""
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('Scores', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"scores-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()

        def campaign(name):
            return s.execute(
                text(
                    "INSERT INTO campaigns (tenant_id, platform, external_id, "
                    "account_id, name, status, created_at, updated_at) VALUES "
                    "(:t, 'meta', :ext, 'act_1', :n, 'active', now(), now()) "
                    "RETURNING id"
                ),
                {"t": tenant_id, "ext": uuid.uuid4().hex, "n": name},
            ).scalar_one()

        def metric(cid, day, spend, revenue, conversions, clicks=200):
            s.execute(
                text(
                    "INSERT INTO campaign_metrics (tenant_id, campaign_id, date, "
                    "impressions, clicks, conversions, spend_cents, revenue_cents) "
                    "VALUES (:t, :c, :d, 10000, :cl, :cv, :sp, :rv)"
                ),
                {
                    "t": tenant_id,
                    "c": cid,
                    "d": day,
                    "cl": clicks,
                    "cv": conversions,
                    "sp": spend * 100,
                    "rv": revenue * 100,
                },
            )

        scored = campaign("Improving")
        for days_back in range(8, 1, -1):  # 7 baseline days
            metric(scored, YESTERDAY - timedelta(days=days_back - 1), 100, 200, 10)
        metric(scored, YESTERDAY, 100, 400, 20)  # ROAS 2.0 -> 4.0

        thin = campaign("Thin")
        metric(thin, YESTERDAY - timedelta(days=1), 100, 200, 10)
        metric(thin, YESTERDAY - timedelta(days=2), 100, 200, 10)
        metric(thin, YESTERDAY, 100, 200, 10)
        s.commit()
    yield {"tenant_id": tenant_id, "scored": scored, "thin": thin}
    with Session(sync_engine) as s:
        for table in ("fact_scaling_scores", "campaign_metrics", "campaigns"):
            s.execute(
                text(f"DELETE FROM {table} WHERE tenant_id = :t"),  # nosec B608
                {"t": tenant_id},
            )
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def _rows(sync_engine, tenant_id):
    with Session(sync_engine) as s:
        return s.execute(
            text(
                "SELECT entity_id, date, score, action, health_score, "
                "recommendations, platform, entity_level FROM fact_scaling_scores "
                "WHERE tenant_id = :t"
            ),
            {"t": tenant_id},
        ).all()


def test_scores_yesterday_against_previous_week(sync_engine, scored_tenant):
    from app.workers.tasks import scores

    with patch.object(scores, "publish_event"):
        result = scores.calculate_daily_scores.apply().get()

    assert result["campaigns_scored"] >= 1
    rows = _rows(sync_engine, scored_tenant["tenant_id"])
    assert len(rows) == 1
    entity_id, day, score, action, health, recs, platform, level = rows[0]
    assert entity_id == str(scored_tenant["scored"])
    assert day == YESTERDAY
    assert score > 0  # ROAS doubled vs baseline
    assert action in {"scale", "watch", "fix", "pause"}
    assert 0 <= health <= 100
    assert isinstance(recs, list)
    assert (platform, level) == ("meta", "campaign")


def test_campaign_with_thin_history_is_not_scored(sync_engine, scored_tenant):
    from app.workers.tasks import scores

    with patch.object(scores, "publish_event"):
        scores.calculate_daily_scores.apply().get()

    ids = {r[0] for r in _rows(sync_engine, scored_tenant["tenant_id"])}
    assert str(scored_tenant["thin"]) not in ids


def test_rerun_updates_instead_of_duplicating(sync_engine, scored_tenant):
    from app.workers.tasks import scores

    with patch.object(scores, "publish_event"):
        scores.calculate_daily_scores.apply().get()
        scores.calculate_daily_scores.apply().get()

    assert len(_rows(sync_engine, scored_tenant["tenant_id"])) == 1


def test_daily_scores_are_scheduled():
    from app.workers.celery_app import celery_app

    tasks = {e["task"] for e in celery_app.conf.beat_schedule.values()}
    assert "app.workers.tasks.calculate_daily_scores" in tasks
