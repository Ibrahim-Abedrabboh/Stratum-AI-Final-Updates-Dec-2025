"""tenant_ga4_connections: a workspace's Google Analytics 4 connection

Holds the encrypted Google refresh token and the chosen property, so the
nightly rollup can compare platform revenue with measured GA4 revenue.

Production safety: creates a new, empty table with its index, enables and
forces row-level security and adds the tenant policy used by every tenant
table (migration 068). No existing row is read or changed, but the foreign
keys take SHARE ROW EXCLUSIVE locks on tenants and users (writes wait, reads
do not) for the few milliseconds the DDL takes; lock_timeout makes the
migration fail fast instead of queueing writes behind a long transaction, and
it can simply be retried. The runtime role gets access through the default
privileges set in migration 072.

Rollback: downgrade drops the table and every stored connection. Customers
would have to connect Google Analytics again; collected results stay.

Revision ID: 078_tenant_ga4_connections
Revises: 077_data_deletion_requests
Create Date: 2026-12-30
"""

import sqlalchemy as sa
from alembic import op

revision = "078_tenant_ga4_connections"
down_revision = "077_data_deletion_requests"
branch_labels = None
depends_on = None

_TABLE = "tenant_ga4_connections"
_INDEX = "ix_tenant_ga4_connections_connected_by_user_id"
_POLICY = "tenant_isolation_policy"
# Fail fast rather than queue writes behind a long transaction (as in 068).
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
            unique=True,
        ),
        sa.Column("status", sa.String(20), nullable=False),
        sa.Column("refresh_token_encrypted", sa.Text(), nullable=False),
        sa.Column("property_id", sa.String(20), nullable=True),
        sa.Column("property_name", sa.String(255), nullable=True),
        sa.Column("last_error", sa.String(50), nullable=True),
        sa.Column("last_synced_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("last_synced_date", sa.Date(), nullable=True),
        sa.Column(
            "connected_by_user_id",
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
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(_INDEX, _TABLE, ["connected_by_user_id"])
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
