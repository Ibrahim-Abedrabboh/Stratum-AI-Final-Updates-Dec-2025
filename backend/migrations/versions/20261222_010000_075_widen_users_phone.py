"""users.phone: widen so encrypted phone numbers fit

users.phone is encrypted at rest (encrypt_pii), but the column was created
as VARCHAR(100) in migration 001 and an encrypted number is about 136
characters, so saving a phone failed with "value too long". Pacing alerts
now look up recipients' phones from their profiles, so this has to work.

Production safety: widening a VARCHAR is a catalog-only change in
PostgreSQL (no table rewrite, no data read or changed). It takes a brief
ACCESS EXCLUSIVE lock on users; lock_timeout makes it fail fast instead of
queueing logins behind a long transaction, and it can simply be retried.

Rollback: downgrade narrows the column back to VARCHAR(100), which fails
if any stored (encrypted) phone is longer; clear or re-save those first.

Revision ID: 075_widen_users_phone
Revises: 074_command_center_dismissals
Create Date: 2026-12-22
"""

import sqlalchemy as sa
from alembic import op

revision = "075_widen_users_phone"
down_revision = "074_command_center_dismissals"
branch_labels = None
depends_on = None

_LOCK_TIMEOUT = "SET LOCAL lock_timeout = '5s'"


def upgrade() -> None:
    op.execute(_LOCK_TIMEOUT)
    op.alter_column(
        "users",
        "phone",
        existing_type=sa.String(length=100),
        type_=sa.String(length=512),
        existing_nullable=True,
    )


def downgrade() -> None:
    op.execute(_LOCK_TIMEOUT)
    op.alter_column(
        "users",
        "phone",
        existing_type=sa.String(length=512),
        type_=sa.String(length=100),
        existing_nullable=True,
    )
