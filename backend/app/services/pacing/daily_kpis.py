"""Read access to the materialized ``daily_kpis`` rollups.

``rollup_daily_kpis`` writes one all-platform row (``platform`` null) and one
row per platform for each day, with no account or campaign. This module reads
those rollups for the pacing API in the frontend client's camelCase shape,
with money converted from cents to dollars.
"""

from datetime import date
from typing import Any, Dict, List, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.pacing import DailyKPI

MAX_DAILY_KPI_RANGE_DAYS = 366


def _dollars(cents: Optional[int]) -> Optional[float]:
    return None if cents is None else cents / 100


def _serialize(row: DailyKPI) -> Dict[str, Any]:
    return {
        "id": str(row.id),
        "tenantId": row.tenant_id,
        "date": row.date.isoformat(),
        "platform": row.platform,
        "campaignId": row.campaign_id,
        "spend": _dollars(row.spend_cents),
        "revenue": _dollars(row.revenue_cents),
        "conversions": row.conversions,
        "impressions": row.impressions,
        "clicks": row.clicks,
        "roas": row.roas,
        "cpa": _dollars(row.cpa_cents),
        "ctr": row.ctr,
    }


async def list_daily_kpis(
    db: AsyncSession,
    tenant_id: int,
    start_date: date,
    end_date: date,
    platform: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """Daily rollup rows for one tenant, oldest first.

    ``platform`` None returns the all-platform rows; a platform name returns
    that platform's rows. Account- and campaign-level rows are never included.
    """
    platform_filter = (
        DailyKPI.platform.is_(None)
        if platform is None
        else DailyKPI.platform == platform
    )
    result = await db.execute(
        select(DailyKPI)
        .where(
            DailyKPI.tenant_id == tenant_id,
            DailyKPI.date >= start_date,
            DailyKPI.date <= end_date,
            DailyKPI.account_id.is_(None),
            DailyKPI.campaign_id.is_(None),
            platform_filter,
        )
        .order_by(DailyKPI.date)
    )
    return [_serialize(row) for row in result.scalars().all()]
