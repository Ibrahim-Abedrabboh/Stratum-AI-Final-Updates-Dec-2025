"""The KPI rollup serialises runs per tenant (review follow-up, B-079).

rollup_daily_kpis deletes and re-inserts rows whose scope columns are NULL,
which the unique constraint cannot protect. Two overlapping runs for one
tenant would both delete and both insert, duplicating history. A
transaction-scoped advisory lock per tenant is taken before anything else.
"""

from datetime import date
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.services.pacing.forecast_pipeline import rollup_daily_kpis


@pytest.mark.asyncio
async def test_rollup_takes_tenant_advisory_lock_first():
    executed = []

    async def _execute(stmt, *args, **kwargs):
        executed.append(str(stmt))
        result = MagicMock()
        result.all.return_value = []
        return result

    db = MagicMock()
    db.execute = AsyncMock(side_effect=_execute)
    db.flush = AsyncMock()

    await rollup_daily_kpis(db, 42, through=date(2026, 12, 16))

    assert "pg_advisory_xact_lock" in executed[0]
