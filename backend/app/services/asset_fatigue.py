"""Creative asset fatigue heuristic.

One definition shared by ``POST /assets/{id}/calculate-fatigue`` and the
nightly ``calculate_all_fatigue_scores`` task, so both write the same score.
"""

from datetime import UTC, datetime
from typing import Any, Optional

# Score at or above which an asset counts as fatigued. Matches the default
# threshold of ``GET /assets/fatigued``.
FATIGUED_THRESHOLD = 70.0


def asset_fatigue_score(asset: Any, now: Optional[datetime] = None) -> float:
    """Return a 0-100 fatigue score from an asset's usage and delivery stats.

    Factors, each capped: times used (30), days since first use (30),
    impression volume above 100k (20) and CTR below 1% (20).

    Args:
        asset: Object with ``times_used``, ``first_used_at``, ``impressions``
            and ``ctr`` attributes, such as a ``CreativeAsset``.
        now: Reference time (timezone-aware); defaults to the current UTC time.
    """
    now = now or datetime.now(UTC)
    score = 0.0

    if asset.times_used and asset.times_used > 0:
        score += min(30, asset.times_used * 3)

    if asset.first_used_at:
        days_active = (now - asset.first_used_at).days
        score += min(30, days_active * 0.5)

    if asset.impressions and asset.impressions > 100000:
        score += min(20, (asset.impressions / 100000) * 5)

    # A CTR of 0 or None adds nothing, as in the original endpoint.
    if asset.ctr and asset.ctr < 1.0:
        score += 20 - (asset.ctr * 10)

    return float(min(100, score))
