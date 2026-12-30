# =============================================================================
# Stratum AI - Apply Actions Task Integration Tests
# =============================================================================
"""
Integration tests for the autopilot execution pipeline
(``tasks.apply_single_action`` / ``tasks.apply_actions_queue``).

These drive the real Celery task bodies (asyncio.run + the app's own
async_session_factory against the test database) through the full
orchestration: status validation, signal-health deferral, cap
validation, the enforcement gate (allowed / hard-block / soft-block /
confirmed override), executor dispatch, and result persistence.

The tasks open their own DB sessions on their own event loop, so unlike
the API tests these seed *committed* rows via the sync engine and clean
them up in teardown. WebSocket publishing (Redis pub/sub) is mocked;
platform execution uses the executors' mock mode.
"""

import asyncio
import json
import uuid
from datetime import date, datetime, timezone
from typing import Any, Dict, Optional
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy.orm import Session

from app.autopilot.enforcer import EnforcementMode, EnforcementResult
from app.models.trust_layer import (
    FactActionsQueue,
    FactSignalHealthDaily,
    SignalHealthStatus,
)
from app.tasks import apply_actions_queue as mod

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def _dispose_task_loop_connections():
    """Discard global-engine connections pooled under the task's event loop.

    Each Celery task body here runs via ``asyncio.run()`` and uses the
    app's module-level async engine, leaving pooled asyncpg connections
    bound to a loop that closes when the task returns. The tasks defend
    themselves at entry (``_reset_async_engine``), but later tests on the
    session-scoped loop that reach the global engine (any code path that
    opens its own session instead of the DI override) would pick up a
    dead-loop connection and fail with "Future attached to a different
    loop". Dispose via the sync facade — ``close=False`` swaps the pool
    without awaiting closes across loops, so no event loop is needed.
    """
    yield
    from app.db.session import async_engine

    async_engine.sync_engine.dispose(close=False)


# =============================================================================
# Seed helpers (committed rows — the task reads via its own session)
# =============================================================================


def _allowed() -> EnforcementResult:
    return EnforcementResult(allowed=True, mode=EnforcementMode.ADVISORY)


def _hard_block() -> EnforcementResult:
    return EnforcementResult(
        allowed=False,
        mode=EnforcementMode.HARD_BLOCK,
        warnings=["budget cap exceeded"],
        violations=[{"rule": "budget_cap"}],
    )


def _soft_block(token: str = "confirm-tok-123") -> EnforcementResult:
    return EnforcementResult(
        allowed=False,
        mode=EnforcementMode.SOFT_BLOCK,
        warnings=["needs confirmation"],
        requires_confirmation=True,
        confirmation_token=token,
    )


@pytest.fixture
def seeded(sync_engine):
    """A committed tenant + factory for committed queue actions.

    Yields a dict with the tenant id and an ``add_action`` factory; every
    row created here is deleted (and the tenant removed) on teardown.
    """
    from app.base_models import Tenant, User

    session = Session(bind=sync_engine)
    tenant = Tenant(
        name="Exec Pipeline Tenant",
        slug=f"exec-pipeline-{uuid.uuid4().hex[:10]}",
    )
    session.add(tenant)
    session.commit()

    # The applied_by_user_id FK requires a real user row.
    operator = User(
        tenant_id=tenant.id,
        email=f"exec-op-{uuid.uuid4().hex[:8]}@test.local",
        email_hash=uuid.uuid4().hex + uuid.uuid4().hex,
        password_hash="x",
    )
    session.add(operator)
    session.commit()

    created_action_ids = []
    created_health_ids = []

    def add_action(
        status: str = "approved",
        platform: str = "meta",
        action_type: str = "budget_increase",
        amount: int = 50,
        tenant_id: Optional[int] = None,
        **overrides: Any,
    ) -> uuid.UUID:
        action = FactActionsQueue(
            tenant_id=tenant_id or tenant.id,
            date=date.today(),
            action_type=action_type,
            entity_type="campaign",
            entity_id=f"cmp-{uuid.uuid4().hex[:8]}",
            entity_name="Exec Test Campaign",
            platform=platform,
            action_json=json.dumps({"amount": amount}),
            status=status,
        )
        for key, value in overrides.items():
            setattr(action, key, value)
        session.add(action)
        session.commit()
        created_action_ids.append(action.id)
        return action.id

    def add_health_row(status: SignalHealthStatus) -> None:
        row = FactSignalHealthDaily(
            tenant_id=tenant.id,
            date=datetime.now(timezone.utc).date(),
            platform="meta",
            status=status,
        )
        session.add(row)
        session.commit()
        created_health_ids.append(row.id)

    def set_frozen(frozen: bool = True) -> None:
        """Upsert the tenant's enforcement settings with the freeze flag so the
        worker's own session reads the operator emergency-stop state."""
        from app.models.autopilot import TenantEnforcementSettings

        row = (
            session.query(TenantEnforcementSettings)
            .filter_by(tenant_id=tenant.id)
            .one_or_none()
        )
        if row is None:
            row = TenantEnforcementSettings(
                tenant_id=tenant.id, autopilot_frozen=frozen
            )
            session.add(row)
        else:
            row.autopilot_frozen = frozen
        session.commit()

    def set_mode(mode: str) -> None:
        """Set the tenant's enforcement mode for the worker's own session."""
        from app.models.autopilot import EnforcementMode as DBMode
        from app.models.autopilot import TenantEnforcementSettings

        session.add(
            TenantEnforcementSettings(tenant_id=tenant.id, default_mode=DBMode(mode))
        )
        session.commit()

    # The signal-health gate now fails CLOSED on no recent data (P0 TRUST-001),
    # so a tenant with no rollup would defer every action. Seed a healthy rollup
    # (trust_layer's enum spells it OK, not HEALTHY) for today by default; tests
    # that exercise the gate add their own DEGRADED/CRITICAL row, which wins on
    # severity at the latest date.
    add_health_row(SignalHealthStatus.OK)

    yield {
        "tenant_id": tenant.id,
        "user_id": operator.id,
        "add_action": add_action,
        "add_health_row": add_health_row,
        "set_frozen": set_frozen,
        "set_mode": set_mode,
        "session": session,
    }

    from app.models.autopilot import TenantEnforcementSettings

    settings_row = (
        session.query(TenantEnforcementSettings)
        .filter_by(tenant_id=tenant.id)
        .one_or_none()
    )
    if settings_row is not None:
        session.delete(settings_row)
        session.commit()

    for aid in created_action_ids:
        row = session.get(FactActionsQueue, aid)
        if row is not None:
            session.delete(row)
    for hid in created_health_ids:
        row = session.get(FactSignalHealthDaily, hid)
        if row is not None:
            session.delete(row)
    session.commit()
    session.delete(session.get(User, operator.id))
    session.commit()
    session.delete(session.get(Tenant, tenant.id))
    session.commit()
    session.close()


def reload_action(session: Session, action_id: uuid.UUID) -> FactActionsQueue:
    session.expire_all()
    return session.get(FactActionsQueue, action_id)


def run_single(action_id: uuid.UUID, enforcement: EnforcementResult, user_id: int = 7):
    """Run apply_single_action with WS publishing mocked, executor mock mode
    pinned, and a fixed enforcement outcome (the enforcer itself is covered
    elsewhere)."""
    with (
        patch.object(mod, "publish_action_status_update", AsyncMock()),
        patch.object(
            mod, "enforce_before_execute", AsyncMock(return_value=enforcement)
        ),
        patch.object(mod.settings, "use_mock_ad_data", True),
    ):
        return mod.apply_single_action.apply(
            kwargs={"action_id": str(action_id), "user_id": user_id}
        ).get()


def run_rollback(action_id: uuid.UUID, user_id: int = 7):
    """Run rollback_action with WS publishing mocked and executor mock mode."""
    with (
        patch.object(mod, "publish_action_status_update", AsyncMock()),
        patch.object(mod.settings, "use_mock_ad_data", True),
    ):
        return mod.rollback_action.apply(
            kwargs={"action_id": str(action_id), "user_id": user_id}
        ).get()


# =============================================================================
# apply_single_action
# =============================================================================


class TestApplySingleAction:
    def test_unknown_action_id_errors(self):
        with patch.object(mod, "publish_action_status_update", AsyncMock()):
            result = mod.apply_single_action.apply(
                kwargs={"action_id": str(uuid.uuid4()), "user_id": 1}
            ).get()
        assert result == {"status": "error", "error": "Action not found"}

    def test_non_approved_status_is_rejected(self, seeded):
        action_id = seeded["add_action"](status="queued")
        result = run_single(action_id, _allowed())
        assert result["status"] == "error"
        assert "expected approved" in result["error"]

    def test_happy_path_applies_and_persists(self, seeded):
        action_id = seeded["add_action"](status="approved", amount=50)

        result = run_single(action_id, _allowed(), user_id=seeded["user_id"])

        assert result == {"status": "success", "action_id": str(action_id)}
        row = reload_action(seeded["session"], action_id)
        assert row.status == "applied"
        assert row.applied_at is not None
        assert row.applied_by_user_id == seeded["user_id"]
        after = json.loads(row.after_value)
        assert after["daily_budget"] == 10050  # mock executor: 10000 + 50
        assert json.loads(row.platform_response)["status"] == "success"

    def test_cap_violation_fails_action(self, seeded):
        caps = mod.get_autopilot_caps()
        over_cap = int(caps["max_daily_budget_change"]) + 1
        action_id = seeded["add_action"](status="approved", amount=over_cap)

        result = run_single(action_id, _allowed())

        assert result["status"] == "error"
        assert "exceeds max" in result["error"]
        row = reload_action(seeded["session"], action_id)
        assert row.status == "failed"

    def test_hard_block_is_terminal_failed(self, seeded):
        action_id = seeded["add_action"](status="approved")

        result = run_single(action_id, _hard_block())

        assert result["status"] == "blocked"
        assert result["requires_confirmation"] is False
        row = reload_action(seeded["session"], action_id)
        assert row.status == "failed"
        assert "Enforcement (hard_block)" in row.error

    def test_soft_block_returns_to_pending_with_token(self, seeded):
        action_id = seeded["add_action"](status="approved")

        result = run_single(action_id, _soft_block(token="tok-abc"))

        assert result["status"] == "blocked"
        assert result["requires_confirmation"] is True
        assert result["confirmation_token"] == "tok-abc"
        row = reload_action(seeded["session"], action_id)
        assert row.status == "pending_approval"
        assert row.confirmation_token == "tok-abc"

    def test_confirmed_soft_block_override_executes(self, seeded):
        action_id = seeded["add_action"](
            status="approved",
            enforcement_confirmed_at=datetime.now(timezone.utc),
            enforcement_confirmed_by_user_id=seeded["user_id"],
        )

        result = run_single(action_id, _soft_block(), user_id=seeded["user_id"])

        assert result == {"status": "success", "action_id": str(action_id)}
        row = reload_action(seeded["session"], action_id)
        assert row.status == "applied"

    def test_degraded_signal_health_defers(self, seeded):
        seeded["add_health_row"](SignalHealthStatus.DEGRADED)
        action_id = seeded["add_action"](status="approved")

        result = run_single(action_id, _allowed())

        assert result == {"status": "error", "error": "Signal health degraded"}
        row = reload_action(seeded["session"], action_id)
        assert row.status == "approved"  # left for a later sweep

    def test_unsupported_platform_fails(self, seeded):
        action_id = seeded["add_action"](status="approved", platform="linkedin")

        result = run_single(action_id, _allowed())

        assert result["status"] == "error"
        assert "Unsupported platform" in result["error"]
        row = reload_action(seeded["session"], action_id)
        assert row.status == "failed"

    def test_claim_is_atomic_and_one_shot(self, seeded):
        """CEL-001: the approved->applying claim can only be won once."""
        action_id = seeded["add_action"](status="approved")

        async def _claim_twice():
            from app.db.session import async_session_factory

            async with async_session_factory() as db:
                first = await mod.claim_action_for_execution(db, action_id)
            async with async_session_factory() as db:
                second = await mod.claim_action_for_execution(db, action_id)
            return first, second

        first, second = asyncio.run(_claim_twice())
        assert first is True
        assert second is False
        assert reload_action(seeded["session"], action_id).status == "applying"

    def test_second_dispatch_does_not_reapply_budget(self, seeded):
        """CEL-001: re-dispatching an applied action must NOT mutate again."""
        action_id = seeded["add_action"](status="approved", amount=50)

        first = run_single(action_id, _allowed(), user_id=seeded["user_id"])
        second = run_single(action_id, _allowed(), user_id=seeded["user_id"])

        assert first == {"status": "success", "action_id": str(action_id)}
        assert second["status"] == "error"  # not re-executed
        row = reload_action(seeded["session"], action_id)
        # Budget applied exactly once (10000 + 50), not compounded to 10100.
        assert json.loads(row.after_value)["daily_budget"] == 10050

    def test_frozen_tenant_defers_without_applying(self, seeded):
        """Emergency stop: a frozen tenant's approved action is refused and
        left APPROVED (not failed), so it resumes once unfrozen."""
        seeded["set_frozen"](True)
        action_id = seeded["add_action"](status="approved")

        result = run_single(action_id, _allowed())

        assert result == {"status": "error", "error": "Autopilot frozen"}
        row = reload_action(seeded["session"], action_id)
        assert row.status == "approved"  # untouched, awaiting resume


# =============================================================================
# apply_actions_queue (sweep)
# =============================================================================


class TestApplyActionsQueueSweep:
    def test_sweep_applies_all_approved_for_tenant(self, seeded):
        first = seeded["add_action"](status="approved", amount=10)
        second = seeded["add_action"](
            status="approved", platform="google", action_type="pause_campaign"
        )
        ignored_queued = seeded["add_action"](status="queued")

        with (
            patch.object(mod, "publish_action_status_update", AsyncMock()),
            patch.object(
                mod, "enforce_before_execute", AsyncMock(return_value=_allowed())
            ),
            patch.object(mod.settings, "use_mock_ad_data", True),
        ):
            result = mod.apply_actions_queue.apply(
                kwargs={"tenant_id": seeded["tenant_id"]}
            ).get()

        assert result["status"] == "success"
        assert result["processed"] == 2
        assert result["failed"] == 0
        session = seeded["session"]
        assert reload_action(session, first).status == "applied"
        assert reload_action(session, second).status == "applied"
        assert reload_action(session, ignored_queued).status == "queued"

    def test_sweep_mixes_success_and_enforcement_block(self, seeded):
        allowed_id = seeded["add_action"](status="approved", amount=10)
        blocked_id = seeded["add_action"](status="approved", amount=20)

        outcomes = {str(allowed_id): _allowed(), str(blocked_id): _hard_block()}

        async def per_action(db, action, action_details):
            return outcomes[str(action.id)]

        with (
            patch.object(mod, "publish_action_status_update", AsyncMock()),
            patch.object(mod, "enforce_before_execute", per_action),
            patch.object(mod.settings, "use_mock_ad_data", True),
        ):
            result = mod.apply_actions_queue.apply(
                kwargs={"tenant_id": seeded["tenant_id"]}
            ).get()

        assert result["processed"] == 1
        assert result["failed"] == 1
        session = seeded["session"]
        assert reload_action(session, allowed_id).status == "applied"
        blocked = reload_action(session, blocked_id)
        assert blocked.status == "failed"
        assert "Enforcement" in blocked.error

    def test_sweep_with_no_approved_actions_is_noop(self, seeded):
        with patch.object(mod, "publish_action_status_update", AsyncMock()):
            result = mod.apply_actions_queue.apply(
                kwargs={"tenant_id": seeded["tenant_id"]}
            ).get()
        assert result == {"status": "success", "processed": 0, "failed": 0}

    def test_sweep_skips_every_action_when_frozen(self, seeded):
        """Emergency stop halts the whole sweep before any enforcement/health
        check — nothing is processed or failed, and rows stay APPROVED."""
        seeded["set_frozen"](True)
        first = seeded["add_action"](status="approved", amount=10)
        second = seeded["add_action"](status="approved", amount=20)

        with (
            patch.object(mod, "publish_action_status_update", AsyncMock()),
            patch.object(
                mod, "enforce_before_execute", AsyncMock(return_value=_allowed())
            ),
            patch.object(mod.settings, "use_mock_ad_data", True),
        ):
            result = mod.apply_actions_queue.apply(
                kwargs={"tenant_id": seeded["tenant_id"]}
            ).get()

        assert result == {"status": "success", "processed": 0, "failed": 0}
        session = seeded["session"]
        assert reload_action(session, first).status == "approved"
        assert reload_action(session, second).status == "approved"


class TestRollbackAction:
    """TRUST-006: revert an applied action via its inverse."""

    def test_rollback_applied_action_marks_rolled_back(self, seeded):
        action_id = seeded["add_action"](
            status="applied", action_type="budget_increase"
        )
        result = run_rollback(action_id, user_id=seeded["user_id"])

        assert result["status"] == "success"
        row = reload_action(seeded["session"], action_id)
        assert row.status == "rolled_back"
        assert json.loads(row.platform_response)["inverse_action"] == "budget_decrease"

    def test_rollback_rejects_non_applied(self, seeded):
        action_id = seeded["add_action"](status="approved")
        result = run_rollback(action_id)
        assert result["status"] == "error"
        assert "applied" in result["error"].lower()

    def test_rollback_rejects_non_reversible(self, seeded):
        action_id = seeded["add_action"](
            status="applied", action_type="generate_report"
        )
        result = run_rollback(action_id)
        assert result["status"] == "error"
        assert "reversible" in result["error"].lower()

    def test_rollback_unknown_action_errors(self):
        result = run_rollback(uuid.uuid4())
        assert result["status"] == "error"


if __name__ == "__main__":
    pytest.main([__file__, "-v"])


# =============================================================================
# Advisory mode: recommends, never runs
# =============================================================================


class TestAdvisoryNeverRuns:
    """These use the real enforcer, unlike the tests above."""

    @staticmethod
    def _run(task, **kwargs):
        execute = AsyncMock()
        with (
            patch.object(mod, "publish_action_status_update", AsyncMock()),
            patch.dict(mod.PLATFORM_EXECUTORS, {"meta": AsyncMock()}),
        ):
            mod.PLATFORM_EXECUTORS["meta"].execute_action = execute
            result = task.apply(kwargs=kwargs).get()
        return result, execute

    def _assert_back_in_queue(self, seeded, action_id):
        row = reload_action(seeded["session"], action_id)
        assert row.status == "queued"  # still a recommendation, not a failure
        assert row.approved_at is None
        assert row.approved_by_user_id is None
        assert "Advisory" in row.error

    def test_approved_action_goes_back_to_the_queue(self, seeded):
        seeded["set_mode"]("advisory")
        action_id = seeded["add_action"](
            action_type="budget_decrease",
            approved_at=datetime.now(timezone.utc),
            approved_by_user_id=seeded["user_id"],
        )

        result, execute = self._run(
            mod.apply_single_action, action_id=str(action_id), user_id=1
        )

        assert result["status"] == "blocked"
        execute.assert_not_called()
        self._assert_back_in_queue(seeded, action_id)

    def test_queue_sweep_runs_nothing(self, seeded):
        seeded["set_mode"]("advisory")
        action_id = seeded["add_action"](action_type="budget_decrease")

        _result, execute = self._run(
            mod.apply_actions_queue, tenant_id=seeded["tenant_id"]
        )

        execute.assert_not_called()
        self._assert_back_in_queue(seeded, action_id)

    @pytest.mark.parametrize("task_name", ["single", "sweep"])
    def test_hold_drops_an_earlier_confirmation(self, seeded, task_name):
        """An admin's confirmation given before the switch to Advisory must not
        let a later approval run the action without a new one."""
        from app.models.autopilot import EnforcementMode as DBMode
        from app.models.autopilot import TenantEnforcementSettings

        session = seeded["session"]
        seeded["set_mode"]("advisory")
        action_id = seeded["add_action"](
            action_type="budget_increase",
            enforcement_confirmed_at=datetime.now(timezone.utc),
            enforcement_confirmed_by_user_id=seeded["user_id"],
        )

        def run():
            if task_name == "single":
                return self._run(
                    mod.apply_single_action, action_id=str(action_id), user_id=1
                )
            return self._run(mod.apply_actions_queue, tenant_id=seeded["tenant_id"])

        run()

        self._assert_back_in_queue(seeded, action_id)
        row = reload_action(session, action_id)
        assert row.enforcement_confirmed_at is None
        assert row.enforcement_confirmed_by_user_id is None

        # Back in Soft Block, a manager's approval alone is not enough.
        session.query(TenantEnforcementSettings).filter_by(
            tenant_id=seeded["tenant_id"]
        ).update({"default_mode": DBMode.SOFT_BLOCK})
        row.status = "approved"
        session.commit()

        _result, execute = run()

        execute.assert_not_called()
        assert reload_action(session, action_id).status == "pending_approval"

    def test_sweep_writes_a_hold_in_its_own_tenant(self, seeded):
        """Under RLS a held action must be written before the sweep moves on.
        Written later, in the next tenant's scope, its UPDATE matches no row
        and the whole sweep fails."""
        from sqlalchemy import event, text

        from app.base_models import Tenant

        session = seeded["session"]
        seeded["set_mode"]("advisory")
        held_id = seeded["add_action"](action_type="budget_decrease")

        other = Tenant(name="Next Tenant", slug=f"exec-next-{uuid.uuid4().hex[:10]}")
        session.add(other)
        session.commit()
        health = FactSignalHealthDaily(
            tenant_id=other.id,
            date=datetime.now(timezone.utc).date(),
            platform="meta",
            status=SignalHealthStatus.OK,
        )
        session.add(health)
        session.commit()
        next_id = seeded["add_action"](
            action_type="budget_decrease", tenant_id=other.id
        )

        def restricted_role(_session, _transaction, connection):
            connection.execute(text("SET LOCAL ROLE stratum_app"))

        execute = AsyncMock(
            return_value={"success": True, "after_value": {}, "platform_response": {}}
        )
        event.listen(Session, "after_begin", restricted_role)
        try:
            with (
                patch.object(mod, "publish_action_status_update", AsyncMock()),
                patch.dict(mod.PLATFORM_EXECUTORS, {"meta": AsyncMock()}),
            ):
                mod.PLATFORM_EXECUTORS["meta"].execute_action = execute
                result = mod.apply_actions_queue.apply().get()
            swept = result["status"]
        except Exception as exc:  # noqa: BLE001 - asserted below, after cleanup
            swept = repr(exc)
        finally:
            event.remove(Session, "after_begin", restricted_role)

        next_status = reload_action(session, next_id).status
        session.delete(session.get(FactActionsQueue, next_id))
        session.delete(session.get(FactSignalHealthDaily, health.id))
        session.commit()
        session.execute(
            text("DELETE FROM tenant_enforcement_settings WHERE tenant_id = :t"),
            {"t": other.id},
        )
        session.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": other.id})
        session.commit()

        assert swept == "success"
        assert next_status == "applied"
        execute.assert_called_once()
        self._assert_back_in_queue(seeded, held_id)

    def test_reading_the_mode_never_creates_the_settings_row(self, seeded):
        """Two first requests must not race to insert the tenant's only
        settings row: the loser would fail on the unique tenant_id."""
        from sqlalchemy import text

        from app.autopilot.enforcer import AutopilotEnforcer
        from app.db.session import async_session_factory
        from app.db.tenant_context import set_current_tenant
        from app.models.autopilot import TenantEnforcementSettings

        session = seeded["session"]

        async def _is_advisory():
            set_current_tenant(seeded["tenant_id"])
            async with async_session_factory() as db:
                await db.execute(text("SET LOCAL lock_timeout = '1s'"))
                return await AutopilotEnforcer(db).is_advisory(seeded["tenant_id"])

        # The other request has inserted the row and not committed yet.
        session.add(TenantEnforcementSettings(tenant_id=seeded["tenant_id"]))
        session.flush()
        try:
            assert asyncio.run(_is_advisory()) is False
        finally:
            session.rollback()

    @pytest.mark.parametrize(
        ("mode", "allowed"), [("advisory", False), ("soft_block", True)]
    )
    def test_shared_execution_gate(self, seeded, sync_engine, mode, allowed):
        """The rules engine and automation runner ask this gate, not the enforcer."""
        from app.autopilot.gate import (
            evaluate_execution_gate,
            evaluate_execution_gate_sync,
        )
        from app.db.session import async_session_factory
        from app.db.tenant_context import set_current_tenant

        seeded["set_mode"](mode)

        async def _async_gate():
            set_current_tenant(seeded["tenant_id"])
            async with async_session_factory() as db:
                return await evaluate_execution_gate(db, seeded["tenant_id"])

        with Session(bind=sync_engine) as db:
            decision = evaluate_execution_gate_sync(db, seeded["tenant_id"])
        assert decision.allowed is allowed
        assert asyncio.run(_async_gate()).allowed is allowed
