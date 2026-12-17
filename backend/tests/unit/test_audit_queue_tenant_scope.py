"""The audit-log queue processor writes what the middleware queued."""

import json
from unittest.mock import MagicMock, patch

from app.workers.tasks import audit as mod


class _FakeSession:
    def __init__(self):
        self.flushed_under = []
        self.pending = []

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def add(self, obj):
        self.pending.append(obj)

    def flush(self):
        for obj in self.pending:
            self.flushed_under.append(obj.tenant_id)
        self.pending = []

    def commit(self):
        self.flush()


def test_queued_values_map_to_model_fields():
    """The middleware queues old_values/new_values; the model has old_value/new_value."""
    entry = {
        "tenant_id": 5,
        "action": "update",
        "resource_type": "campaign",
        "old_values": {"budget": 1},
        "new_values": {"budget": 2},
    }
    queue = [json.dumps(entry).encode()]
    fake_redis = MagicMock()
    fake_redis.lpop.side_effect = lambda key: queue.pop(0) if queue else None
    session = _FakeSession()
    added = []
    session.add = lambda obj: (added.append(obj), session.pending.append(obj))

    with (
        patch("redis.from_url", return_value=fake_redis),
        patch.object(mod, "SyncSessionLocal", return_value=session),
    ):
        assert mod.process_audit_log_queue.run() == {"processed": 1}

    assert added[0].old_value == {"budget": 1}
    assert added[0].new_value == {"budget": 2}
