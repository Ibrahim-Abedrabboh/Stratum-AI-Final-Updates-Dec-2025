"""users.email, users.full_name: widen so encrypted values fit

Both columns hold encrypt_pii output (Fernet token, base64-encoded again),
which is far longer than the input, but were created as VARCHAR(255) in
migration 001. Only 79 ASCII characters (39 Arabic) fit, so registering,
inviting or renaming with a longer email or name failed with "value too
long". The API accepts up to 255 characters for each; 255 four-byte
characters (the worst case) encrypt to 1928, so VARCHAR(2048) holds every
accepted input. Same fix as migration 075 for users.phone.

Production safety: widening a VARCHAR is a catalog-only change in
PostgreSQL (no table rewrite, no data read or changed), and neither column
is indexed (lookups use email_hash) or referenced by a view. Each ALTER
takes a brief ACCESS EXCLUSIVE lock on users; lock_timeout makes it fail
fast instead of queueing logins behind a long transaction, and it can
simply be retried.

Rollback: downgrade narrows both columns back to VARCHAR(255). Unlike the
upgrade, that is not catalog-only: PostgreSQL rewrites users and rebuilds
its indexes under the ACCESS EXCLUSIVE lock (lock_timeout bounds only the
wait for the lock), and it fails, rolling back, if any stored (encrypted)
value is longer than 255 characters, which is any email or name over 79
ASCII characters saved after this migration. Older application code works
with the wider columns, so an application rollback should leave the schema
at 076 rather than downgrade.

Revision ID: 076_widen_users_email_full_name
Revises: 075_widen_users_phone
Create Date: 2026-12-23
"""

import sqlalchemy as sa
from alembic import op

revision = "076_widen_users_email_full_name"
down_revision = "075_widen_users_phone"
branch_labels = None
depends_on = None

_LOCK_TIMEOUT = "SET LOCAL lock_timeout = '5s'"
_COLUMNS = (("email", False), ("full_name", True))


def upgrade() -> None:
    op.execute(_LOCK_TIMEOUT)
    for column, nullable in _COLUMNS:
        op.alter_column(
            "users",
            column,
            existing_type=sa.String(length=255),
            type_=sa.String(length=2048),
            existing_nullable=nullable,
        )


def downgrade() -> None:
    op.execute(_LOCK_TIMEOUT)
    for column, nullable in _COLUMNS:
        op.alter_column(
            "users",
            column,
            existing_type=sa.String(length=2048),
            type_=sa.String(length=255),
            existing_nullable=nullable,
        )
