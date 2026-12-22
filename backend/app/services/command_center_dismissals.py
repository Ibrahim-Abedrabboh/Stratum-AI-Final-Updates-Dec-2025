"""Command Center dismissals.

A dismissal is a ``fact_actions_queue`` row with status ``dismissed`` and
action type ``dismiss_recommendation``: nothing is executed, and the row is
the audit record of who dismissed which recommendation and when.

Owner decision: a dismissed campaign stays hidden while its nightly
recommendation (``fact_scaling_scores.action``) stays the same as the one
dismissed, and comes back as soon as the recommendation changes, even if it
later changes back.
"""

import json
from datetime import date
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import FactScalingScore
from app.models.trust_layer import FactActionsQueue

DISMISS_ACTION_TYPE = "dismiss_recommendation"
DISMISSED_STATUS = "dismissed"


def _action_of(score: FactScalingScore) -> str:
    return score.action or "watch"


def _details(row: FactActionsQueue) -> dict[str, Any]:
    try:
        details = json.loads(row.action_json or "{}")
    except (TypeError, ValueError):
        return {}
    return details if isinstance(details, dict) else {}


async def _latest_dismissals(
    db: AsyncSession, tenant_id: int
) -> dict[str, tuple[str, date]]:
    """Newest dismissal per campaign: ``{str(campaign_id): (action, score_date)}``."""
    rows = (
        await db.execute(
            select(FactActionsQueue)
            .where(
                FactActionsQueue.tenant_id == tenant_id,
                FactActionsQueue.action_type == DISMISS_ACTION_TYPE,
                FactActionsQueue.status == DISMISSED_STATUS,
            )
            .order_by(FactActionsQueue.created_at)
        )
    ).scalars()
    latest: dict[str, tuple[str, date]] = {}
    for row in rows:
        details = _details(row)
        try:
            campaign_id = str(details["campaign_id"])
            action = str(details["dismissed_action"])
            score_date = date.fromisoformat(details["score_date"])
        except (KeyError, TypeError, ValueError):
            continue
        latest[campaign_id] = (action, score_date)
    return latest


async def hidden_campaign_ids(
    db: AsyncSession,
    tenant_id: int,
    current_scores: dict[str, FactScalingScore],
) -> set[str]:
    """Campaign ids (as strings) whose current recommendation is dismissed.

    A dismissal holds only while every score since the dismissed one has
    recommended the same action.
    """
    dismissals = await _latest_dismissals(db, tenant_id)
    candidates = {
        campaign_id: dismissal
        for campaign_id, dismissal in dismissals.items()
        if campaign_id in current_scores
        and _action_of(current_scores[campaign_id]) == dismissal[0]
    }
    if not candidates:
        return set()

    earliest = min(score_date for _, score_date in candidates.values())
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
        action, score_date = candidates[score.entity_id]
        if score.date > score_date and _action_of(score) != action:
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


def dismissal_row(
    *,
    tenant_id: int,
    user_id: Optional[int],
    campaign_id: int,
    entity_id: str,
    entity_name: Optional[str],
    platform: str,
    score: FactScalingScore,
) -> FactActionsQueue:
    """The queue row that records one dismissal (never executed)."""
    action = _action_of(score)
    return FactActionsQueue(
        tenant_id=tenant_id,
        date=score.date,
        action_type=DISMISS_ACTION_TYPE,
        entity_type="campaign",
        entity_id=entity_id,
        entity_name=entity_name,
        platform=platform,
        action_json=json.dumps(
            {
                "source": "command_center",
                "campaign_id": campaign_id,
                "dismissed_action": action,
                "scaling_score": score.score,
                "score_date": score.date.isoformat(),
                "reason": f"Command Center: dismissed '{action}' recommendation",
            }
        ),
        status=DISMISSED_STATUS,
        created_by_user_id=user_id,
    )
