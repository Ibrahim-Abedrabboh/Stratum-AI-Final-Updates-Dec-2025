# =============================================================================
# Stratum AI - Database tenant context for Row-Level Security
# =============================================================================
"""
Feed the authenticated tenant to PostgreSQL row-level security.

The RLS policies (migrations 032, 034, 055, 056, 068) compare each row's
``tenant_id`` with ``current_tenant_id()``, which reads the ``app.tenant_id``
setting, and let ``is_superadmin()`` (``app.is_superadmin``) see every row.
This module owns the only code that sets those two values.

How it works (``audit/RLS-ACTIVATION-PLAN.md``, phase 1):

* A context variable holds the current tenant id. It is set from
  authenticated context only: ``TenantMiddleware`` (JWT), the API-key
  dependency, ``get_current_user`` (database row), and ``tenant_scope`` for
  Celery tasks and scripts. Never from request input.
* A second context variable records a superadmin whose role was verified
  against the database (``require_super_admin``). A JWT claim alone never
  sets it.
* A SQLAlchemy ``after_begin`` listener runs
  ``set_config('app.tenant_id', …, true)`` at the start of every transaction.
  ``true`` makes the value transaction-local, which is required behind
  PgBouncer in transaction pooling mode: a session-level ``SET`` would leak
  one tenant's context to the next client on the same server connection.
* With no tenant in context the tenant is written as empty,
  ``current_tenant_id()`` returns 0 and a non-superuser role sees no tenant
  rows. That is fail-closed.

While the application still connects as a superuser (phases 1-4) PostgreSQL
ignores the policies, so this module changes no query result yet.
"""

from __future__ import annotations

import inspect
import re
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar, Token
from typing import Any, Optional

from sqlalchemy import event, text
from sqlalchemy.engine import Connection, Engine
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session, SessionTransaction
from sqlalchemy.pool import Pool

_current_tenant_id: ContextVar[Optional[int]] = ContextVar(
    "stratum_db_tenant_id", default=None
)
_superadmin_verified: ContextVar[bool] = ContextVar(
    "stratum_db_superadmin_verified", default=False
)

_SET_CONTEXT_SQL = text(
    "SELECT set_config('app.tenant_id', :tenant_id, true), "
    "set_config('app.is_superadmin', :is_superadmin, true)"
)


def _normalise_tenant_id(tenant_id: Any) -> Optional[int]:
    """Return a positive int tenant id, or None for anything else (fail closed)."""
    if isinstance(tenant_id, bool) or not isinstance(tenant_id, (int, str)):
        return None
    try:
        value = int(tenant_id)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def get_current_tenant_id() -> Optional[int]:
    """Tenant id that the next transaction will be scoped to, if any."""
    return _current_tenant_id.get()


def is_superadmin_verified() -> bool:
    """True only after the superadmin role was confirmed against the database."""
    return _superadmin_verified.get()


def set_current_tenant(tenant_id: Any) -> Token[Optional[int]]:
    """Scope later transactions in this context to ``tenant_id``.

    Call only with a tenant taken from authenticated context. Returns the
    token for :func:`reset_current_tenant`.
    """
    return _current_tenant_id.set(_normalise_tenant_id(tenant_id))


def reset_current_tenant(token: Token[Optional[int]]) -> None:
    """Restore the tenant context that was active before ``set_current_tenant``."""
    _current_tenant_id.reset(token)


def mark_superadmin_verified() -> Token[bool]:
    """Record that the caller's superadmin role was verified in the database."""
    return _superadmin_verified.set(True)


def _context_params() -> dict[str, str]:
    # Always written, even when empty: fail-closed must not depend on the
    # previous transaction's settings having been reset.
    tenant_id = _current_tenant_id.get()
    superadmin = _superadmin_verified.get()
    return {
        "tenant_id": str(tenant_id) if tenant_id is not None else "",
        "is_superadmin": "true" if superadmin else "false",
    }


@event.listens_for(Session, "after_begin")
def _apply_rls_context(
    session: Session, transaction: SessionTransaction, connection: Connection
) -> None:
    """Set the transaction-local RLS settings when a transaction begins."""
    connection.execute(_SET_CONTEXT_SQL, _context_params())


# -----------------------------------------------------------------------------
# Re-scope inside an open transaction (RLS phase 3)
# -----------------------------------------------------------------------------
# A sweep that loops over tenants in one transaction, or code using a raw
# engine connection, would otherwise keep whatever context the transaction
# began with. Before every statement, if the context differs from what this
# connection last applied in the current transaction, it is applied again.
# The marker lives on the pooled connection record and is cleared whenever
# the transaction ends, so a fresh transaction always re-applies.
_APPLIED_KEY = "stratum_rls_applied"
_TXN_CONTROL = re.compile(
    r"\s*(ROLLBACK|RELEASE|SAVEPOINT|BEGIN|COMMIT|END)\b", re.IGNORECASE
)


def _literal_set_sql(params: dict[str, str]) -> str:
    """SQL with the values inlined: driver-agnostic, injection-safe here
    because the tenant is a normalised int (or empty) and the flag a literal."""
    tenant = params["tenant_id"]
    if tenant and not (tenant.isascii() and tenant.isdigit()):
        raise ValueError("tenant id must be digits")
    flag = "true" if params["is_superadmin"] == "true" else "false"
    return (
        f"SELECT set_config('app.tenant_id', '{tenant}', true), "
        f"set_config('app.is_superadmin', '{flag}', true)"
    )


@event.listens_for(Engine, "before_cursor_execute")
def _rescope_before_statement(
    conn: Connection,
    cursor: Any,
    statement: str,
    parameters: Any,
    context: Any,
    executemany: bool,
) -> None:
    if conn.dialect.name != "postgresql" or not conn.in_transaction():
        return
    # Transaction control runs while a failed transaction is still aborted
    # (ROLLBACK TO SAVEPOINT); the next real statement re-applies instead.
    if _TXN_CONTROL.match(statement):
        return
    params = _context_params()
    marker = (params["tenant_id"], params["is_superadmin"])
    if conn.info.get(_APPLIED_KEY) == marker:
        return
    cursor.execute(_literal_set_sql(params))
    conn.info[_APPLIED_KEY] = marker


def _forget_applied(conn: Connection, *args: Any) -> None:
    conn.info.pop(_APPLIED_KEY, None)


# Transaction end (and a rolled-back savepoint) discards transaction-local
# settings, so the marker must go with them.
for _evt in ("commit", "rollback", "rollback_savepoint"):
    event.listen(Engine, _evt, _forget_applied)


@event.listens_for(Pool, "reset")
def _forget_applied_on_reset(
    dbapi_connection: Any, connection_record: Any, reset_state: Any
) -> None:
    connection_record.info.pop(_APPLIED_KEY, None)


async def apply_to_session(session: AsyncSession) -> None:
    """Re-apply the context to a transaction that began before it was known.

    Authentication dependencies read the database (API key, user row) before
    they know the tenant, so the session's first transaction starts without
    context. Call this right after setting the tenant there.
    """
    # Duck-typed: anything without a live transaction (a test double, a
    # closed session) gets nothing; its next transaction runs after_begin.
    in_transaction = getattr(session, "in_transaction", None)
    if callable(in_transaction) and in_transaction() is True:
        await session.execute(_SET_CONTEXT_SQL, _context_params())


@contextmanager
def tenant_scope(tenant_id: Any) -> Iterator[Optional[int]]:
    """Scope every transaction opened inside the block to ``tenant_id``.

    For Celery tasks, scripts and sweeps that loop over tenants (open one
    scope per tenant). Yields the normalised tenant id, or None when the
    value was not a valid tenant id, in which case nothing is scoped.
    """
    token = set_current_tenant(tenant_id)
    try:
        yield _current_tenant_id.get()
    finally:
        reset_current_tenant(token)


# -----------------------------------------------------------------------------
# Celery: scope each task to the tenant_id argument it was called with
# -----------------------------------------------------------------------------
_task_tokens: dict[str, Token[Optional[int]]] = {}


def tenant_id_from_task_call(task: Any, args: Any, kwargs: Any) -> Optional[int]:
    """Find a ``tenant_id`` argument in a task call, positional or keyword."""
    kwargs = kwargs or {}
    if "tenant_id" in kwargs:
        return _normalise_tenant_id(kwargs["tenant_id"])
    run = getattr(task, "run", None)
    if run is None:
        return None
    try:
        bound = inspect.signature(run).bind_partial(*(args or ()), **kwargs)
    except (TypeError, ValueError):
        return None
    return _normalise_tenant_id(bound.arguments.get("tenant_id"))


def on_task_prerun(
    task_id: Optional[str] = None,
    task: Any = None,
    args: Any = None,
    kwargs: Any = None,
    **_: Any,
) -> None:
    """Celery ``task_prerun`` handler: enter the task's tenant scope."""
    if task_id is None:
        return
    _task_tokens[task_id] = set_current_tenant(
        tenant_id_from_task_call(task, args, kwargs)
    )


def on_task_postrun(task_id: Optional[str] = None, **_: Any) -> None:
    """Celery ``task_postrun`` handler: leave the task's tenant scope."""
    token = _task_tokens.pop(task_id, None) if task_id is not None else None
    if token is not None:
        try:
            reset_current_tenant(token)
        except ValueError:
            # Token from another context (should not happen in prefork/solo
            # pools); clear the value so nothing leaks into the next task.
            _current_tenant_id.set(None)


def connect_celery_signals() -> None:
    """Attach the tenant-scope handlers to Celery's task signals."""
    from celery.signals import task_postrun, task_prerun

    task_prerun.connect(on_task_prerun, weak=False)
    task_postrun.connect(on_task_postrun, weak=False)
