"""
Account deletion requests (GDPR Article 17).

A person asks, an admin decides. Registered apart from the other GDPR tools
because those need the Enterprise plan, and this right does not depend on one.
"""

from datetime import datetime, timedelta, timezone
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.v1.endpoints.users import _safe_decrypt
from app.auth.deps import CurrentUser, get_current_user, require_admin
from app.core.logging import get_logger
from app.db.session import get_async_session
from app.models import (
    AuditAction,
    AuditLog,
    DataDeletionRequest,
    DeletionRequestStatus,
    User,
    UserRole,
)
from app.models.settings import Notification, NotificationCategory, NotificationType
from app.schemas import APIResponse
from app.services.gdpr_erasure import anonymize_user, end_sessions

logger = get_logger(__name__)
router = APIRouter()

# GDPR Article 12(3): act on a request within one month.
RESPONSE_DAYS = 30

DbSession = Annotated[AsyncSession, Depends(get_async_session)]
Me = Annotated[CurrentUser, Depends(get_current_user)]
Admin = Annotated[CurrentUser, Depends(require_admin())]


class DeletionRequestResponse(BaseModel):
    """A request as the person who made it sees it."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    status: DeletionRequestStatus
    created_at: datetime
    due_at: datetime
    decided_at: Optional[datetime]
    decision_note: Optional[str]


class AdminDeletionRequestResponse(DeletionRequestResponse):
    """A request as an admin sees it. Name and email are empty once erased."""

    user_id: int
    user_email: Optional[str] = None
    user_name: Optional[str] = None


class ApproveDeletionRequest(BaseModel):
    """Approval erases the account at once and cannot be undone."""

    confirmation: str = Field(..., pattern=r"^CONFIRM_DELETE$")


class RejectDeletionRequest(BaseModel):
    """GDPR Article 12(4): the person must be told why."""

    note: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=3, max_length=1000)
    ]


def _audit(
    row: DataDeletionRequest, actor_id: int, action: AuditAction, old: Optional[str]
) -> AuditLog:
    return AuditLog(
        tenant_id=row.tenant_id,
        user_id=actor_id,
        action=action,
        resource_type="data_deletion_request",
        resource_id=str(row.id),
        old_value={"status": old} if old else None,
        new_value={"status": row.status},
    )


async def _notify_admins(db: AsyncSession, row: DataDeletionRequest) -> None:
    """Tell the other admins in the app. The person is not named here."""
    admins = await db.execute(
        select(User.id).where(
            User.tenant_id == row.tenant_id,
            User.role == UserRole.ADMIN,
            User.is_active.is_(True),
            User.is_deleted.is_(False),
            User.id != row.user_id,
        )
    )
    for admin_id in admins.scalars():
        db.add(
            Notification(
                tenant_id=row.tenant_id,
                user_id=admin_id,
                title="Account deletion requested",
                message=(
                    "A team member asked for their account to be deleted. "
                    f"Decide by {row.due_at:%d %b %Y}."
                ),
                type=NotificationType.WARNING,
                category=NotificationCategory.SECURITY,
                action_url="/dashboard/gdpr",
                action_label="Review",
            )
        )


@router.post(
    "/delete",
    response_model=APIResponse[DeletionRequestResponse],
    status_code=status.HTTP_201_CREATED,
)
async def request_deletion(
    response: Response, db: DbSession, me: Me
) -> APIResponse[DeletionRequestResponse]:
    """Ask for your account to be erased. Asking again returns the open request."""
    # The partial unique index allows one open request per person, so of two
    # that arrive together only one is stored and announced.
    inserted = await db.execute(
        insert(DataDeletionRequest)
        .values(
            tenant_id=me.tenant_id,
            user_id=me.id,
            due_at=datetime.now(timezone.utc) + timedelta(days=RESPONSE_DAYS),
        )
        .on_conflict_do_nothing(
            index_elements=[DataDeletionRequest.user_id],
            index_where=text("status = 'pending'"),
        )
        .returning(DataDeletionRequest.id)
    )
    created = inserted.scalar_one_or_none() is not None
    result = await db.execute(
        select(DataDeletionRequest).where(
            DataDeletionRequest.user_id == me.id,
            DataDeletionRequest.status == DeletionRequestStatus.PENDING.value,
        )
    )
    row = result.scalar_one()

    if created:
        db.add(_audit(row, me.id, AuditAction.CREATE, None))
        await _notify_admins(db, row)
        await db.commit()
        await db.refresh(row)
        logger.info("gdpr_deletion_requested", request_id=row.id, user_id=me.id)
    else:
        response.status_code = status.HTTP_200_OK

    return APIResponse(
        success=True,
        data=DeletionRequestResponse.model_validate(row),
        message="Deletion request recorded",
    )


@router.get("/delete", response_model=APIResponse[Optional[DeletionRequestResponse]])
async def get_my_deletion_request(
    db: DbSession, me: Me
) -> APIResponse[Optional[DeletionRequestResponse]]:
    """Your latest deletion request, or null if you never made one."""
    result = await db.execute(
        select(DataDeletionRequest)
        .where(DataDeletionRequest.user_id == me.id)
        .order_by(DataDeletionRequest.id.desc())
        .limit(1)
    )
    row = result.scalar_one_or_none()
    return APIResponse(
        success=True,
        data=DeletionRequestResponse.model_validate(row) if row else None,
    )


@router.delete("/delete", response_model=APIResponse[DeletionRequestResponse])
async def cancel_my_deletion_request(
    db: DbSession, me: Me
) -> APIResponse[DeletionRequestResponse]:
    """Withdraw your open deletion request."""
    result = await db.execute(
        select(DataDeletionRequest)
        .where(
            DataDeletionRequest.user_id == me.id,
            DataDeletionRequest.status == DeletionRequestStatus.PENDING.value,
        )
        .with_for_update()
    )
    row = result.scalar_one_or_none()
    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="No open deletion request"
        )
    row.status = DeletionRequestStatus.CANCELLED.value
    row.decided_at = datetime.now(timezone.utc)
    row.decided_by_user_id = me.id
    db.add(_audit(row, me.id, AuditAction.UPDATE, "pending"))
    await db.commit()
    await db.refresh(row)
    logger.info("gdpr_deletion_cancelled", request_id=row.id, user_id=me.id)
    return APIResponse(success=True, data=DeletionRequestResponse.model_validate(row))


def _admin_view(row: DataDeletionRequest, user: User) -> AdminDeletionRequestResponse:
    view = AdminDeletionRequestResponse.model_validate(row)
    if user.gdpr_anonymized_at is None:
        view.user_email = _safe_decrypt(user.email, user.tenant_id)
        view.user_name = _safe_decrypt(user.full_name, user.tenant_id)
    return view


@router.get(
    "/deletion-requests",
    response_model=APIResponse[list[AdminDeletionRequestResponse]],
)
async def list_deletion_requests(
    db: DbSession, admin: Admin
) -> APIResponse[list[AdminDeletionRequestResponse]]:
    """Your organization's deletion requests, open ones first, oldest first."""
    pending = DataDeletionRequest.status == DeletionRequestStatus.PENDING.value
    result = await db.execute(
        select(DataDeletionRequest, User)
        .join(User, User.id == DataDeletionRequest.user_id)
        .where(DataDeletionRequest.tenant_id == admin.tenant_id)
        .order_by(pending.desc(), DataDeletionRequest.due_at)
        .limit(200)
    )
    return APIResponse(
        success=True, data=[_admin_view(row, user) for row, user in result.all()]
    )


async def _lock_pending(
    db: AsyncSession, request_id: int, tenant_id: int
) -> tuple[DataDeletionRequest, User]:
    """The open request and its user, locked so that only one decision wins."""
    result = await db.execute(
        select(DataDeletionRequest)
        .where(
            DataDeletionRequest.id == request_id,
            DataDeletionRequest.tenant_id == tenant_id,
        )
        .with_for_update()
    )
    row = result.scalar_one_or_none()
    user = await db.get(User, row.user_id) if row else None
    if row is None or user is None or user.tenant_id != tenant_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Deletion request not found"
        )
    if row.status != DeletionRequestStatus.PENDING.value:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"This request is already {row.status}",
        )
    return row, user


@router.post(
    "/deletion-requests/{request_id}/approve",
    response_model=APIResponse[AdminDeletionRequestResponse],
)
async def approve_deletion_request(
    request_id: int, body: ApproveDeletionRequest, db: DbSession, admin: Admin
) -> APIResponse[AdminDeletionRequestResponse]:
    """Erase the person's account now. This cannot be undone."""
    row, user = await _lock_pending(db, request_id, admin.tenant_id)
    if user.id == admin.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Another admin must approve your own deletion request",
        )
    if user.role == UserRole.SUPERADMIN:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="A superadmin account cannot be anonymized by a tenant admin",
        )

    await anonymize_user(db, user, tenant_id=admin.tenant_id, requested_by=admin.id)
    await db.refresh(row)
    db.add(_audit(row, admin.id, AuditAction.UPDATE, "pending"))
    await db.commit()
    await db.refresh(row)
    await db.refresh(user)
    await end_sessions(user.id)
    logger.info("gdpr_deletion_approved", request_id=row.id, approved_by=admin.id)
    return APIResponse(
        success=True, data=_admin_view(row, user), message="Account deleted"
    )


@router.post(
    "/deletion-requests/{request_id}/reject",
    response_model=APIResponse[AdminDeletionRequestResponse],
)
async def reject_deletion_request(
    request_id: int, body: RejectDeletionRequest, db: DbSession, admin: Admin
) -> APIResponse[AdminDeletionRequestResponse]:
    """Refuse the request. The person sees the note."""
    row, user = await _lock_pending(db, request_id, admin.tenant_id)
    row.status = DeletionRequestStatus.REJECTED.value
    row.decided_at = datetime.now(timezone.utc)
    row.decided_by_user_id = admin.id
    row.decision_note = body.note
    db.add(_audit(row, admin.id, AuditAction.UPDATE, "pending"))
    db.add(
        Notification(
            tenant_id=admin.tenant_id,
            user_id=user.id,
            title="Account deletion request declined",
            message="See the reason under Settings, GDPR & Privacy.",
            type=NotificationType.INFO,
            category=NotificationCategory.SECURITY,
            action_url="/dashboard/settings/gdpr",
            action_label="See reason",
        )
    )
    await db.commit()
    await db.refresh(row)
    logger.info("gdpr_deletion_rejected", request_id=row.id, rejected_by=admin.id)
    return APIResponse(success=True, data=_admin_view(row, user))
