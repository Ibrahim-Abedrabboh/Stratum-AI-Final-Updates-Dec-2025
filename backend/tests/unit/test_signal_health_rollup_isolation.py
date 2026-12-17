"""Trust-gate review F8: one tenant's failure must not abort the whole rollup."""

from contextlib import asynccontextmanager
from unittest.mock import MagicMock, patch

import pytest

from app.tasks import signal_health_rollup as mod


class _Result:
    def __init__(self, rows=None):
        self._rows = rows or []

    def all(self):
        return self._rows

    def scalar_one_or_none(self):
        return None


class _FakeSession:
    def __init__(self, tenant_ids):
        self.tenant_ids = tenant_ids
        self.added = []
        self.commits = 0
        self.rollbacks = 0

    async def execute(self, stmt):
        if "tenants" in str(stmt):
            return _Result([(t,) for t in self.tenant_ids])
        return _Result()

    def add(self, obj):
        self.added.append(obj)

    async def commit(self):
        self.commits += 1

    async def rollback(self):
        self.rollbacks += 1
        self.added = [o for o in self.added if o.tenant_id != 1]


def _metrics(db, tid, platform, day):
    if tid == 1:
        raise RuntimeError("boom")
    return {
        "emq_score": 95.0,
        "event_loss_pct": 1.0,
        "freshness_minutes": 10,
        "api_error_rate": 0.1,
    }


async def _fetch(db, tid, platform, day):
    return _metrics(db, tid, platform, day)


async def _noop():
    return None


def test_failing_tenant_does_not_block_others():
    session = _FakeSession([1, 2])

    @asynccontextmanager
    async def factory():
        yield session

    with (
        patch.object(mod, "async_session_factory", factory),
        patch.object(mod, "fetch_platform_metrics", _fetch),
        patch("app.db.session.dispose_stale_async_pool", _noop),
        patch.object(mod.signal_health_rollup, "apply_async") as requeue,
    ):
        result = mod.signal_health_rollup.run(target_date="2026-12-16")

    assert {r.tenant_id for r in session.added} == {2}
    assert len(session.added) == len(mod.PLATFORMS)
    assert result["status"] == "partial"
    assert result["failed_tenants"] == [1]
    requeue.assert_called_once()
    assert requeue.call_args.kwargs["kwargs"] == {
        "tenant_id": 1,
        "target_date": "2026-12-16",
    }
