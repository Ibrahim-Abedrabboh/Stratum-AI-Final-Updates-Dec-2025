# =============================================================================
# Stratum AI - execute_action_batch must honour the trust gate (B-026)
# =============================================================================
"""execute_action_batch used to hand every item straight to the platform
adapter: no trust gate, no idempotency claim and no tenant check, while the
single-action task enforced all three. Each batch item must now take the same
path as execute_action before anything reaches the adapter.
"""

from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.autopilot.gate import GateDecision
from app.stratum.workers import automation_runner

pytestmark = pytest.mark.unit


def _action(tenant_id=1, entity_id="c-1", **extra):
    data = {
        "tenant_id": tenant_id,
        "account_id": "act_1",
        "entity_type": "campaign",
        "entity_id": entity_id,
        "action_type": "update_budget",
        "parameters": {"daily_budget": 120},
    }
    data.update(extra)
    if tenant_id is None:
        data.pop("tenant_id")
    return data


@pytest.fixture
def harness(monkeypatch):
    executed: list[str] = []

    class FakeAdapter:
        async def execute_action(self, action):
            executed.append(action.entity_id)
            return SimpleNamespace(status="completed", error_message=None)

        async def cleanup(self):
            return None

    async def fake_get_adapter(platform, credentials):
        return FakeAdapter()

    @asynccontextmanager
    async def fake_session():
        yield object()

    decisions: dict[int, GateDecision] = {}

    async def fake_gate(db, tenant_id):
        return decisions.get(tenant_id, GateDecision(allowed=True))

    claim = AsyncMock(return_value=True)

    import app.autopilot.gate as gate_module
    import app.db.session as session_module
    import app.stratum.adapters.registry as registry

    monkeypatch.setattr(registry, "get_adapter", fake_get_adapter)
    monkeypatch.setattr(session_module, "async_session_factory", fake_session)
    monkeypatch.setattr(gate_module, "evaluate_execution_gate", fake_gate)
    monkeypatch.setattr(automation_runner, "_claim_execution", claim)
    return SimpleNamespace(executed=executed, decisions=decisions, claim=claim)


def _run(actions):
    return automation_runner.execute_action_batch.run(actions, {}, "meta")


def test_gate_blocked_tenant_is_never_executed(harness):
    harness.decisions[1] = GateDecision(allowed=False, reason="signal health critical")

    result = _run([_action(tenant_id=1)])

    assert harness.executed == []
    assert result["blocked"] == 1
    assert result["succeeded"] == 0
    assert result["actions"][0]["status"] == "blocked"


def test_missing_tenant_is_blocked(harness):
    result = _run([_action(tenant_id=None)])

    assert harness.executed == []
    assert result["blocked"] == 1


def test_duplicate_claim_is_skipped(harness):
    harness.claim.return_value = False

    result = _run([_action()])

    assert harness.executed == []
    assert result["actions"][0]["status"] == "skipped"


def test_mixed_batch_executes_only_allowed_tenants(harness):
    harness.decisions[2] = GateDecision(allowed=False, reason="frozen")

    result = _run(
        [_action(tenant_id=1, entity_id="ok"), _action(tenant_id=2, entity_id="no")]
    )

    assert harness.executed == ["ok"]
    assert result["succeeded"] == 1
    assert result["blocked"] == 1


def test_gate_blocked_item_does_not_consume_its_claim(harness):
    """A blocked action must stay retryable once the tenant recovers, so the
    one-hour idempotency claim is only taken for items the gate allows."""
    harness.decisions[1] = GateDecision(allowed=False, reason="signal health degraded")

    _run([_action(tenant_id=1)])

    harness.claim.assert_not_called()
