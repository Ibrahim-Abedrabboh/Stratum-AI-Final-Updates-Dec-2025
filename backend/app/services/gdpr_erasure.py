"""Erase a person's data (GDPR Article 17, right to be forgotten)."""

from datetime import datetime, timezone

from redis.exceptions import RedisError
from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.core.security import anonymize_pii, revoke_user_tokens
from app.models import (
    APIKey,
    AuditAction,
    AuditLog,
    DataDeletionRequest,
    DeletionRequestStatus,
    NotificationPreference,
    User,
)

logger = get_logger(__name__)


async def anonymize_user(
    db: AsyncSession, user: User, *, tenant_id: int, requested_by: int
) -> tuple[list[str], int]:
    """Replace the user's PII and record it in the audit log.

    Irreversible. The caller authorizes it, commits, and then calls
    ``end_sessions``. Returns the tables touched and the rows changed.
    """
    now = datetime.now(timezone.utc)
    user.email = anonymize_pii("email")
    user.email_hash = f"ANON_{user.id}"
    user.full_name = anonymize_pii("name")
    user.phone = None
    user.avatar_url = None
    user.is_active = False
    user.gdpr_anonymized_at = now
    user.preferences = {}

    tables_affected = ["users"]
    records_modified = 1

    statements = {
        "notification_preferences": delete(NotificationPreference).where(
            NotificationPreference.user_id == user.id
        ),
        "api_keys": delete(APIKey).where(APIKey.user_id == user.id),
        # Keep the structure, remove the PII.
        "audit_logs": update(AuditLog)
        .where(AuditLog.user_id == user.id)
        .values(ip_address=None, user_agent=None),
        # Whichever route erased the person, their request is now fulfilled.
        "data_deletion_requests": update(DataDeletionRequest)
        .where(
            DataDeletionRequest.user_id == user.id,
            DataDeletionRequest.status == DeletionRequestStatus.PENDING.value,
        )
        .values(
            status=DeletionRequestStatus.COMPLETED.value,
            decided_by_user_id=requested_by,
            decided_at=now,
        ),
    }
    for table, statement in statements.items():
        changed = (await db.execute(statement)).rowcount
        if changed > 0:
            tables_affected.append(table)
            records_modified += changed

    db.add(
        AuditLog(
            tenant_id=tenant_id,
            user_id=requested_by,
            action=AuditAction.ANONYMIZE,
            resource_type="user",
            resource_id=str(user.id),
            new_value={
                "tables_affected": tables_affected,
                "records_modified": records_modified,
            },
        )
    )
    return tables_affected, records_modified


async def end_sessions(user_id: int) -> None:
    """End every session an anonymized user still holds. Best effort.

    is_active=False is only enforced by endpoints taking the get_current_user
    dependency; most of the API authenticates from request.state alone, so
    without this an anonymised user keeps working for the remainder of their
    token's lifetime. The anonymisation itself is already committed and must
    not be rolled back because Redis is down.
    """
    try:
        await revoke_user_tokens(user_id)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.error(
            "gdpr_session_revocation_failed",
            user_id=user_id,
            error=str(exc),
            detail="User anonymized but active sessions could not be ended",
        )
