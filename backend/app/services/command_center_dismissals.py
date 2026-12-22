"""Command Center dismissals (``command_center_dismissals``).

Owner decision: a dismissed campaign stays hidden while its nightly
recommendation (``fact_scaling_scores.action``) stays the one dismissed,
and comes back as soon as the recommendation changes, even if it later
changes back.

Known limit: ``calculate_daily_scores`` updates a day's score in place, so
if an already-dismissed day is re-scored to another action and then back,
the change in between leaves no trace and the dismissal still holds.
"""

from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import CommandCenterDismissal, FactScalingScore


def _action_of(score: FactScalingScore) -> str:
    return score.action or "watch"


async def _latest_dismissals(
    db: AsyncSession, tenant_id: int, campaign_ids: list[int]
) -> dict[str, CommandCenterDismissal]:
    """Newest dismissal per campaign, keyed by ``str(campaign_id)``."""
    rows = (
        await db.execute(
            select(CommandCenterDismissal)
            .where(
                CommandCenterDismissal.tenant_id == tenant_id,
                CommandCenterDismissal.campaign_id.in_(campaign_ids),
            )
            .order_by(CommandCenterDismissal.created_at, CommandCenterDismissal.id)
        )
    ).scalars()
    return {str(row.campaign_id): row for row in rows}


async def hidden_campaign_ids(
    db: AsyncSession,
    tenant_id: int,
    current_scores: dict[str, FactScalingScore],
) -> set[str]:
    """Campaign ids (as strings) whose current recommendation is dismissed.

    A dismissal holds only while every score since the dismissed one has
    recommended the same action.
    """
    campaign_ids = [int(cid) for cid in current_scores if cid.isdigit()]
    if not campaign_ids:
        return set()
    dismissals = await _latest_dismissals(db, tenant_id, campaign_ids)
    candidates = {
        cid: row
        for cid, row in dismissals.items()
        if _action_of(current_scores[cid]) == row.dismissed_action
    }
    if not candidates:
        return set()

    earliest = min(row.score_date for row in candidates.values())
    history = (
        await db.execute(
            select(FactScalingScore).where(
                FactScalingScore.tenant_id == tenant_id,
                FactScalingScore.entity_level == "campaign",
                FactScalingScore.entity_id.in_(list(candidates)),
                FactScalingScore.date > earliest,
            )
        )
    ).scalars()
    changed: set[str] = set()
    for score in history:
        row = candidates[score.entity_id]
        if score.date > row.score_date and _action_of(score) != row.dismissed_action:
            changed.add(score.entity_id)
    return set(candidates) - changed


async def is_dismissed(
    db: AsyncSession,
    tenant_id: int,
    campaign_id: int,
    current_score: FactScalingScore,
) -> bool:
    """Whether this campaign's current recommendation is already dismissed."""
    hidden = await hidden_campaign_ids(db, tenant_id, {str(campaign_id): current_score})
    return str(campaign_id) in hidden


def new_dismissal(
    *,
    tenant_id: int,
    campaign_id: int,
    user_id: Optional[int],
    score: FactScalingScore,
) -> CommandCenterDismissal:
    """The row that records one dismissal."""
    return CommandCenterDismissal(
        tenant_id=tenant_id,
        campaign_id=campaign_id,
        dismissed_action=_action_of(score),
        score_date=score.date,
        scaling_score=score.score,
        dismissed_by_user_id=user_id,
    )
