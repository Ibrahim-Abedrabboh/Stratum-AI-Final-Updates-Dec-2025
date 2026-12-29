"""data_deletion_requests: record account deletion requests

A person's request to have their account erased (GDPR Article 17), and an
admin's decision on it. Until now the privacy pages posted to a route that
did not exist, so no request was ever stored.

Production safety: creates a new, empty table with its indexes, enables and
forces row-level security and adds the tenant policy used by every tenant
table (migration 068). No existing row is read or changed, but the foreign
keys take SHARE ROW EXCLUSIVE locks on tenants and users (writes wait, reads
do not) for the few milliseconds the DDL takes; lock_timeout makes the
migration fail fast instead of queueing writes behind a long transaction,
and it can simply be retried. The runtime role gets access through the
default privileges set in migration 072.

Rollback: downgrade drops the table and with it every recorded request and
decision. Export them first: they are evidence of how legal requests were
handled.

Revision ID: 077_data_deletion_requests
Revises: 076_widen_users_email_full_name
Create Date: 2026-12-29
"""

import sqlalchemy as sa
from alembic import op

revision = "077_data_deletion_requests"
down_revision = "076_widen_users_email_full_name"
branch_labels = None
depends_on = None

_TABLE = "data_deletion_requests"
_POLICY = "tenant_isolation_policy"
_LOCK_TIMEOUT = "SET LOCAL lock_timeout = '5s'"


def upgrade() -> None:
    op.execute(_LOCK_TIMEOUT)
    op.create_table(
        _TABLE,
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id",
            sa.Integer(),
            sa.ForeignKey("tenants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("status", sa.String(20), nullable=False, server_default="pending"),
        sa.Column("due_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "decided_by_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.String(1000), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_data_deletion_requests_tenant_status", _TABLE, ["tenant_id", "status"]
    )
    # One open request per person, also when two arrive at once.
    op.create_index(
        "uq_data_deletion_requests_pending_user",
        _TABLE,
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.execute(f"ALTER TABLE {_TABLE} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE {_TABLE} FORCE ROW LEVEL SECURITY")
    op.execute(f"""
        CREATE POLICY {_POLICY} ON {_TABLE}
            FOR ALL
            USING (tenant_id = current_tenant_id() OR is_superadmin())
            WITH CHECK (tenant_id = current_tenant_id() OR is_superadmin())
        """)


def downgrade() -> None:
    op.execute(_LOCK_TIMEOUT)
    op.execute(f"DROP POLICY IF EXISTS {_POLICY} ON {_TABLE}")
    op.drop_table(_TABLE)
