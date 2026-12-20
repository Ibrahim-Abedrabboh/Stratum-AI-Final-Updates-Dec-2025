"""Reading the nightly stored campaign scores (``fact_scaling_scores``).

Shared by the Command Center and the dashboard campaign list so both show
the same day's scores and treat old scores the same way.
"""

from datetime import UTC, date, datetime, timedelta
from typing import Optional

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import FactScalingScore

# Stored scores are shown only while this fresh (one missed nightly run is
# tolerated); older scores are not presented as current.
MAX_SCORE_AGE_DAYS = 3


async def latest_campaign_scores(
    db: AsyncSession, tenant_id: int
) -> tuple[Optional[date], dict[str, FactScalingScore]]:
    """The tenant's newest recent campaign scores, keyed by campaign id.

    Returns ``(scored_as_of, {str(campaign_id): row})``, or ``(None, {})``
    when no scores are at most ``MAX_SCORE_AGE_DAYS`` old.
    """
    today = datetime.now(UTC).date()
    scored_as_of = (
        await db.execute(
            select(func.max(FactScalingScore.date)).where(
                FactScalingScore.tenant_id == tenant_id,
                FactScalingScore.entity_level == "campaign",
                FactScalingScore.date >= today - timedelta(days=MAX_SCORE_AGE_DAYS),
            )
        )
    ).scalar_one_or_none()
    if scored_as_of is None:
        return None, {}

    rows = (
        await db.execute(
            select(FactScalingScore).where(
                FactScalingScore.tenant_id == tenant_id,
                FactScalingScore.entity_level == "campaign",
                FactScalingScore.date == scored_as_of,
            )
        )
    ).scalars()
    return scored_as_of, {row.entity_id: row for row in rows}
