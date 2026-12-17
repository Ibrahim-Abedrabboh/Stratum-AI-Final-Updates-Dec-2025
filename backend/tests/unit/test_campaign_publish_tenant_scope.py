"""RLS: publish tasks dispatched with only an id scope to its tenant first."""

from unittest.mock import MagicMock, patch
from uuid import uuid4

from app.workers import campaign_builder_tasks as mod


def _session_returning_nothing():
    session = MagicMock()
    session.__enter__ = MagicMock(return_value=session)
    session.__exit__ = MagicMock(return_value=False)
    session.execute.return_value.scalar_one_or_none.return_value = None
    return session


def test_publish_campaign_scopes_to_the_draft_tenant():
    draft_id, log_id = str(uuid4()), str(uuid4())
    session = _session_returning_nothing()
    calls = []
    with (
        patch.object(mod, "SessionLocal", return_value=session),
        patch(
            "app.db.auth_lookup.scope_to_entity_sync",
            side_effect=lambda db, kind, i: calls.append((kind, i)),
        ),
    ):
        mod.publish_campaign.run(draft_id, log_id)
    assert calls and calls[0] == ("campaign_draft", draft_id)


def test_publish_retry_scopes_to_the_log_tenant():
    log_id = str(uuid4())
    session = _session_returning_nothing()
    calls = []
    with (
        patch.object(mod, "SessionLocal", return_value=session),
        patch(
            "app.db.auth_lookup.scope_to_entity_sync",
            side_effect=lambda db, kind, i: calls.append((kind, i)),
        ),
    ):
        result = mod.publish_retry.run(log_id)
    assert calls == [("publish_log", log_id)]
    assert result == {"status": "error", "reason": "log not found"}
