"""RLS phase 1: tenant context plumbing (audit/RLS-ACTIVATION-PLAN.md)."""

import inspect

import pytest

from app.db import tenant_context as tc


@pytest.fixture(autouse=True)
def _clean_context():
    token = tc.set_current_tenant(None)
    yield
    tc.reset_current_tenant(token)


@pytest.mark.parametrize(
    "value, expected",
    [
        (7, 7),
        ("12", 12),
        (0, None),
        (-3, None),
        (None, None),
        ("abc", None),
        (True, None),
        (7.9, None),
        (object(), None),
    ],
)
def test_invalid_tenant_ids_fail_closed(value, expected):
    with tc.tenant_scope(value) as scoped:
        assert scoped == expected
        assert tc.get_current_tenant_id() == expected


def test_scope_restores_previous_tenant():
    with tc.tenant_scope(1):
        with tc.tenant_scope(2):
            assert tc.get_current_tenant_id() == 2
        assert tc.get_current_tenant_id() == 1
    assert tc.get_current_tenant_id() is None


def test_no_context_writes_explicit_fail_closed_values():
    # Tenancy review: write the empty tenant explicitly rather than rely on
    # the previous transaction's settings having been reset.
    assert tc._context_params() == {"tenant_id": "", "is_superadmin": "false"}


def test_params_are_transaction_local_strings():
    with tc.tenant_scope(5):
        assert tc._context_params() == {"tenant_id": "5", "is_superadmin": "false"}
    assert "true)" in str(tc._SET_CONTEXT_SQL)


def test_jwt_role_alone_never_marks_superadmin():
    assert tc.is_superadmin_verified() is False


class _FakeTask:
    def run(self, tenant_id: int, days: int = 7) -> None:  # pragma: no cover
        pass


class _NoTenantTask:
    def run(self, batch: int) -> None:  # pragma: no cover
        pass


@pytest.mark.parametrize(
    "task, args, kwargs, expected",
    [
        (_FakeTask(), (9,), {}, 9),
        (_FakeTask(), (), {"tenant_id": 4, "days": 1}, 4),
        (_FakeTask(), ("x",), {}, None),
        (_NoTenantTask(), (3,), {}, None),
        (_FakeTask(), (1, 2, 3, 4), {}, None),
    ],
)
def test_tenant_id_from_task_call(task, args, kwargs, expected):
    assert tc.tenant_id_from_task_call(task, args, kwargs) == expected


def test_celery_handlers_scope_and_release():
    tc.on_task_prerun(task_id="t1", task=_FakeTask(), args=(11,), kwargs={})
    assert tc.get_current_tenant_id() == 11
    tc.on_task_postrun(task_id="t1")
    assert tc.get_current_tenant_id() is None
    assert "t1" not in tc._task_tokens


def test_celery_signals_are_connected_by_the_app():
    from celery.signals import task_postrun, task_prerun

    import app.workers.celery_app  # noqa: F401

    def _targets(signal):
        # weak=False stores the function itself; weak refs must be dereferenced.
        return [r[1] if inspect.isfunction(r[1]) else r[1]() for r in signal.receivers]

    receivers = _targets(task_prerun) + _targets(task_postrun)
    assert tc.on_task_prerun in receivers
    assert tc.on_task_postrun in receivers
