"""fact_scaling_scores: health score, recommendations, one row per campaign-day

B-079: calculate_daily_scores now stores nightly campaign scores here and
Command Center reads them. Adds the campaign health score (0-100) and the
scoring recommendations, plus a unique key so a re-run for the same day
updates instead of duplicating. The table had no writer before this, so it
is expected to be empty; the upgrade refuses to run if duplicates exist
rather than deleting anything.

Revision ID: 073_scaling_scores_health_unique
Revises: 072_rls_runtime_role
Create Date: 2026-12-17
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "073_scaling_scores_health_unique"
down_revision = "072_rls_runtime_role"
branch_labels = None
depends_on = None

_UNIQUE = "uq_fact_scaling_scores_entity_day"


def upgrade() -> None:
    duplicates = (
        op.get_bind()
        .execute(
            sa.text(
                "SELECT count(*) FROM (SELECT 1 FROM fact_scaling_scores "
                "GROUP BY tenant_id, date, entity_level, entity_id "
                "HAVING count(*) > 1) d"
            )
        )
        .scalar()
    )
    if duplicates:
        raise RuntimeError(
            f"fact_scaling_scores has {duplicates} duplicate (tenant, date, "
            "entity) groups; resolve them before adding the unique key."
        )

    op.add_column(
        "fact_scaling_scores", sa.Column("health_score", sa.Float(), nullable=True)
    )
    op.add_column(
        "fact_scaling_scores",
        sa.Column("recommendations", postgresql.JSONB(), nullable=True),
    )
    op.create_index(
        _UNIQUE,
        "fact_scaling_scores",
        ["tenant_id", "date", "entity_level", "entity_id"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index(_UNIQUE, table_name="fact_scaling_scores")
    op.drop_column("fact_scaling_scores", "recommendations")
    op.drop_column("fact_scaling_scores", "health_score")
