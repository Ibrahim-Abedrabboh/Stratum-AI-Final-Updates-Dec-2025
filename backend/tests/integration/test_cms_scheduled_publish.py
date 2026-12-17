"""Scheduled CMS posts are published by the beat sweep.

B-079: the schedule endpoint sets status "scheduled" and scheduled_at, but
nothing ever published those posts. The old task wrote columns CMSPost does
not have and was never scheduled.
"""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def posts(sync_engine):
    now = datetime.now(UTC)
    rows = {
        "due": ("scheduled", now - timedelta(minutes=5), False),
        "future": ("scheduled", now + timedelta(hours=2), False),
        "draft": ("draft", now - timedelta(minutes=5), False),
        "deleted": ("scheduled", now - timedelta(minutes=5), True),
    }
    ids = {}
    with Session(sync_engine) as s:
        for key, (status, scheduled_at, deleted) in rows.items():
            ids[key] = s.execute(
                text(
                    "INSERT INTO cms_posts (id, title, slug, status, scheduled_at, "
                    "is_deleted) VALUES (:id, :t, :slug, :st, :at, :del) "
                    "RETURNING id"
                ),
                {
                    "id": uuid.uuid4(),
                    "t": f"Post {key}",
                    "slug": f"sched-{key}-{uuid.uuid4().hex[:8]}",
                    "st": status,
                    "at": scheduled_at,
                    "del": deleted,
                },
            ).scalar_one()
        s.commit()
    yield ids
    with Session(sync_engine) as s:
        for post_id in ids.values():
            s.execute(
                text("DELETE FROM cms_workflow_logs WHERE post_id = :p"), {"p": post_id}
            )
            s.execute(text("DELETE FROM cms_posts WHERE id = :p"), {"p": post_id})
        s.commit()


def _post(sync_engine, post_id):
    with Session(sync_engine) as s:
        return s.execute(
            text("SELECT status, published_at FROM cms_posts WHERE id = :p"),
            {"p": post_id},
        ).one()


def _logs(sync_engine, post_id):
    with Session(sync_engine) as s:
        return s.execute(
            text(
                "SELECT action, from_status, to_status, performed_by_role "
                "FROM cms_workflow_logs WHERE post_id = :p"
            ),
            {"p": post_id},
        ).all()


def test_due_scheduled_post_is_published(sync_engine, posts):
    from app.workers.tasks import cms

    with patch.object(cms, "_invalidate_cdn_cache") as invalidate:
        result = cms.publish_scheduled_cms_posts.apply().get()

    assert result["published"] >= 1
    status, published_at = _post(sync_engine, posts["due"])
    assert status == "published"
    assert published_at is not None
    assert _logs(sync_engine, posts["due"]) == [
        ("published", "scheduled", "published", "system")
    ]
    invalidated = {c.args[0].id for c in invalidate.call_args_list}
    assert posts["due"] in invalidated


def test_future_draft_and_deleted_posts_are_untouched(sync_engine, posts):
    from app.workers.tasks import cms

    with patch.object(cms, "_invalidate_cdn_cache"):
        cms.publish_scheduled_cms_posts.apply().get()

    assert _post(sync_engine, posts["future"]) == ("scheduled", None)
    assert _post(sync_engine, posts["draft"]) == ("draft", None)
    assert _post(sync_engine, posts["deleted"]) == ("scheduled", None)


def test_second_run_does_not_publish_again(sync_engine, posts):
    from app.workers.tasks import cms

    with patch.object(cms, "_invalidate_cdn_cache"):
        cms.publish_scheduled_cms_posts.apply().get()
        cms.publish_scheduled_cms_posts.apply().get()

    assert len(_logs(sync_engine, posts["due"])) == 1


def test_sweep_is_on_the_beat_schedule():
    from app.workers.celery_app import celery_app

    tasks = {e["task"] for e in celery_app.conf.beat_schedule.values()}
    assert "app.workers.tasks.publish_scheduled_cms_posts" in tasks
