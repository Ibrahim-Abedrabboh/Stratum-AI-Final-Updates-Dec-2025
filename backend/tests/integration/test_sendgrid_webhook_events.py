"""SendGrid event webhook: each event updates its campaign's counters.

Processing used to raise TypeError on every event (a structlog keyword
clash), so no delivery, open or bounce was ever recorded.
"""

from datetime import UTC, datetime

import pytest
import pytest_asyncio
from sqlalchemy import text

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


@pytest_asyncio.fixture
async def campaign(db_session, test_tenant) -> dict:
    from app.models.newsletter import NewsletterCampaign

    c = NewsletterCampaign(
        name="Spring", subject="Hello", status="sent", tenant_id=test_tenant["id"]
    )
    db_session.add(c)
    await db_session.flush()
    return {"id": c.id}


async def _counters(db_session, campaign_id):
    await db_session.execute(text("RESET ROLE"))
    return (
        await db_session.execute(
            text("SELECT total_delivered FROM newsletter_campaigns WHERE id = :i"),
            {"i": campaign_id},
        )
    ).one()


async def test_sendgrid_event_updates_its_campaign(db_session, campaign):
    from app.api.v1.endpoints import sendgrid_webhook as mod
    from tests.integration.conftest import RLS_APP_ROLE, RLS_ENFORCED

    if RLS_ENFORCED:
        await db_session.execute(text(f"SET LOCAL ROLE {RLS_APP_ROLE}"))
    event = mod.SendGridEvent(
        email="reader@example.com",
        event="delivered",
        timestamp=int(datetime.now(UTC).timestamp()),
        campaign_id=str(campaign["id"]),
    )
    await mod._process_single_event(db_session, event)
    assert (await _counters(db_session, campaign["id"])).total_delivered == 1
