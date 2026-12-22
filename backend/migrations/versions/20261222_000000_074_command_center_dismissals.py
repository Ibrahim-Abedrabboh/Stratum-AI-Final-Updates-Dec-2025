"""command_center_dismissals: Command Center Dismiss records

A user's dismissal of a campaign's Command Center recommendation. The
campaign stays hidden while its nightly recommendation stays the dismissed
one (owner decision). Dismissals are kept out of fact_actions_queue because
they are not automation actions.

Production safety: creates a new, empty table with its index, enables and
forces row-level security and adds the tenant policy used by every tenant
table (migration 068). No existing row is read or changed, but the foreign
keys take SHARE ROW EXCLUSIVE locks on tenants, campaigns and users (writes
wait, reads do not) for the few milliseconds the DDL takes; lock_timeout
makes the migration fail fast instead of queueing writes behind a long
transaction, and it can simply be retried. The runtime role gets access
through the default privileges set in migration 072.

Rollback: downgrade drops the table and every recorded dismissal (the
campaigns simply show again); it takes ACCESS EXCLUSIVE locks on the three
referenced tables, also bounded by lock_timeout.

Revision ID: 074_command_center_dismissals
Revises: 073_scaling_scores_health_unique
Create Date: 2026-12-22
"""

import sqlalchemy as sa
from alembic import op

revision = "074_command_center_dismissals"
down_revision = "073_scaling_scores_health_unique"
branch_labels = None
depends_on = None

_TABLE = "command_center_dismissals"
_INDEX = "ix_command_center_dismissals_tenant_campaign"
_POLICY = "tenant_isolation_policy"
# Fail fast rather than queue writes behind a long transaction (as in 068).
_LOCK_TIMEOUT = "SET LOCAL lock_timeout = '5s'"


def upgrade() -> None:
    op.execute(_LOCK_TIMEOUT)
    op.create_table(
        _TABLE,
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        sa.Column(
            "tenant_id",
            sa.Integer(),
            sa.ForeignKey("tenants.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "campaign_id",
            sa.Integer(),
            sa.ForeignKey("campaigns.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("dismissed_action", sa.String(20), nullable=False),
        sa.Column("score_date", sa.Date(), nullable=False),
        sa.Column("scaling_score", sa.Float(), nullable=True),
        sa.Column(
            "dismissed_by_user_id",
            sa.Integer(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(_INDEX, _TABLE, ["tenant_id", "campaign_id"])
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
    op.drop_index(_INDEX, table_name=_TABLE)
    op.drop_table(_TABLE)
