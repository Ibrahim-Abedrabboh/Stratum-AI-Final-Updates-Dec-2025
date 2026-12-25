# =============================================================================
# Stratum AI - Pre-authentication lookups under row-level security
# =============================================================================
"""
Find the tenant of a user, email or API key before the tenant is known.

Under row-level security a transaction with no tenant context sees no tenant
rows, but authentication must locate a user before it knows the tenant. The
database functions from migration 069 return only identifiers (user id,
tenant id). The helpers here call them, switch the transaction's tenant
context to the answer, and leave the caller to read the full row through the
normal RLS-enforced query.

Every helper takes an identifier the caller already trusts for this purpose:
a verified token subject, a hash of a secret, or an email the user typed in a
sign-in or recovery flow. Do not call them with values from other inputs.
"""

from __future__ import annotations

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, Optional

from sqlalchemy import ColumnElement, or_, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.db.tenant_context import (
    apply_to_session,
    reset_current_tenant,
    set_current_tenant,
)


def in_live_tenant(tenant_id_column: Any) -> ColumnElement[bool]:
    """SQL condition: the row's tenant exists and is not deleted.

    ``tenants`` has no RLS policy, so this works before the tenant is known.
    """
    from sqlalchemy.orm import aliased

    from app.base_models import Tenant

    # Aliased so the subquery never correlates with a Tenant in the outer query.
    live = aliased(Tenant)
    return (
        select(live.id)
        .where(live.id == tenant_id_column, live.is_deleted == False)  # noqa: E712
        .exists()
    )


def account_in_live_tenant() -> ColumnElement[bool]:
    """SQL condition for ``User`` rows: the account may still be used.

    Deleting a tenant leaves its users active, so every query that loads a user
    to authenticate them must include this. Superadmins are platform accounts:
    deleting the tenant they happen to live in must not lock them out.
    """
    from app.base_models import User, UserRole

    return or_(User.role == UserRole.SUPERADMIN, in_live_tenant(User.tenant_id))


async def scope_to_tenant(db: AsyncSession, tenant_id: Optional[int]) -> None:
    """Scope this request/task and the open transaction to ``tenant_id``."""
    set_current_tenant(tenant_id)
    await apply_to_session(db)


async def user_tenant(db: AsyncSession, user_id: int) -> Optional[int]:
    """Tenant of a non-deleted user, or None."""
    return (
        await db.execute(text("SELECT auth_user_tenant(:u)").bindparams(u=int(user_id)))
    ).scalar_one_or_none()


async def scope_to_user(db: AsyncSession, user_id: int) -> Optional[int]:
    """Scope to the tenant that owns ``user_id``; returns it (None if unknown).

    With an unknown user the tenant is cleared, so the following read finds
    nothing (fail closed).
    """
    tenant_id = await user_tenant(db, user_id)
    await scope_to_tenant(db, tenant_id)
    return tenant_id


async def users_by_email_hash(
    db: AsyncSession, email_hash: str
) -> list[tuple[int, int]]:
    """(user_id, tenant_id) of every non-deleted user with this email hash."""
    rows = await db.execute(
        text("SELECT user_id, tenant_id FROM auth_users_by_email_hash(:h)").bindparams(
            h=email_hash
        )
    )
    return [(int(r.user_id), int(r.tenant_id)) for r in rows]


async def membership_tenant_ids(db: AsyncSession, user_id: int) -> list[int]:
    """Tenants where ``user_id`` has an active membership."""
    rows = await db.execute(
        text("SELECT tenant_id FROM auth_user_membership_tenants(:u)").bindparams(
            u=int(user_id)
        )
    )
    return [int(r.tenant_id) for r in rows]


async def scope_to_api_key(db: AsyncSession, key_hash: str) -> Optional[int]:
    """Scope to the tenant that owns the API key with ``key_hash``."""
    tenant_id = (
        await db.execute(text("SELECT auth_api_key_tenant(:h)").bindparams(h=key_hash))
    ).scalar_one_or_none()
    await scope_to_tenant(db, tenant_id)
    return tenant_id


@asynccontextmanager
async def tenant_visit(db: AsyncSession, tenant_id: int) -> AsyncIterator[None]:
    """Read inside ``tenant_id`` for the block, then restore the previous scope.

    Used when one user's data spans tenants (their memberships), so the
    caller's own tenant context is back in place afterwards.
    """
    token = set_current_tenant(tenant_id)
    await apply_to_session(db)
    try:
        yield
    finally:
        # No SQL here: if the block failed the transaction may be aborted.
        # The engine hook re-applies the restored context on the next statement.
        reset_current_tenant(token)


# -----------------------------------------------------------------------------
# Tasks keyed by an entity id (migration 070)
# -----------------------------------------------------------------------------
ENTITY_KINDS = frozenset(
    {
        "action",
        "campaign_draft",
        "publish_log",
        "newsletter_campaign",
        "drip_execution",
        "whatsapp_message",
        "drip_enrollment",
    }
)


def _entity_tenant_sql(kind: str, entity_id: object) -> Any:
    if kind not in ENTITY_KINDS:
        raise ValueError(f"unknown entity kind: {kind}")
    return text("SELECT rls_entity_tenant(:k, :i)").bindparams(k=kind, i=str(entity_id))


async def scope_to_entity(
    db: AsyncSession, kind: str, entity_id: object
) -> Optional[int]:
    """Scope to the tenant that owns an allow-listed entity (None if unknown).

    For tasks dispatched with only an entity id. With an unknown entity the
    tenant is cleared, so the task's read finds nothing (fail closed).
    """
    tenant_id = (
        await db.execute(_entity_tenant_sql(kind, entity_id))
    ).scalar_one_or_none()
    await scope_to_tenant(db, tenant_id)
    return tenant_id


def scope_to_entity_sync(db: Session, kind: str, entity_id: object) -> Optional[int]:
    """Synchronous variant of :func:`scope_to_entity` for sync worker sessions."""
    tenant_id = db.scalar(_entity_tenant_sql(kind, entity_id))
    set_current_tenant(tenant_id)
    return tenant_id


def live_tenant_ids_sync(db: Session) -> list[int]:
    """Ids of live tenants, for sweeps that visit each tenant in turn.

    ``tenants`` has no tenant column and no RLS policy, so this read needs no
    context. A sweep then sets each tenant before reading that tenant's rows.
    """
    from app.base_models import Tenant

    return [
        int(row[0])
        for row in db.execute(
            select(Tenant.id).where(Tenant.is_deleted == False)  # noqa: E712
        )
    ]


async def live_tenant_ids(db: AsyncSession) -> list[int]:
    """Async variant of :func:`live_tenant_ids_sync`."""
    from app.base_models import Tenant

    result = await db.execute(
        select(Tenant.id).where(Tenant.is_deleted == False)  # noqa: E712
    )
    return [int(row[0]) for row in result]
