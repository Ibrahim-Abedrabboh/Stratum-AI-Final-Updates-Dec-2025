"""Newsletter paths that run without a signed-in user must reach their campaign.

The open/click tracking pixels, the SendGrid event webhook and the send
scheduler have no tenant in context. Under row-level security (run with
STRATUM_TEST_RLS=1, as CI does) they must scope to the campaign's own
tenant, or the counters and sends silently stop.
"""

from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
import pytest_asyncio
from sqlalchemy import text

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


@pytest_asyncio.fixture
async def campaign(db_session, test_tenant) -> dict:
    from app.base_models import LandingPageSubscriber
    from app.models.newsletter import NewsletterCampaign

    c = NewsletterCampaign(
        name="Spring", subject="Hello", status="sent", tenant_id=test_tenant["id"]
    )
    s = LandingPageSubscriber(email="reader@example.com", source_page="landing")
    db_session.add_all([c, s])
    await db_session.flush()
    return {"id": c.id, "subscriber_id": s.id}


async def _counters(db_session, campaign_id):
    await db_session.execute(text("RESET ROLE"))
    return (
        await db_session.execute(
            text(
                "SELECT total_opened, total_clicked, total_delivered "
                "FROM newsletter_campaigns WHERE id = :i"
            ),
            {"i": campaign_id},
        )
    ).one()


async def test_open_pixel_counts_the_open(client, db_session, campaign):
    res = await client.get(
        f"/api/v1/newsletter/track/open/{campaign['id']}/{campaign['subscriber_id']}"
    )
    assert res.status_code == 200
    assert (await _counters(db_session, campaign["id"])).total_opened == 1


async def test_click_counts_the_click(client, db_session, campaign):
    res = await client.get(
        f"/api/v1/newsletter/track/click/{campaign['id']}/{campaign['subscriber_id']}",
        params={"url": "https://example.com/offer"},
    )
    assert res.status_code == 302
    assert (await _counters(db_session, campaign["id"])).total_clicked == 1


def test_scheduler_dispatches_with_the_campaign_tenant(sync_engine):
    """The beat scheduler finds due campaigns in every tenant (committed rows)."""
    from sqlalchemy.orm import Session

    from app.base_models import Tenant
    from app.models.newsletter import NewsletterCampaign
    from app.workers import newsletter_tasks as mod

    with Session(sync_engine) as s:
        tenant = Tenant(name="NL", slug=f"nl-{datetime.now(UTC).timestamp()}")
        s.add(tenant)
        s.flush()
        c = NewsletterCampaign(
            name="Due",
            subject="Due",
            status="scheduled",
            scheduled_at=datetime.now(UTC) - timedelta(minutes=1),
            tenant_id=tenant.id,
        )
        s.add(c)
        s.commit()
        tenant_id, campaign_id = tenant.id, c.id
    try:
        delay = MagicMock()
        with patch.object(mod.send_newsletter_campaign, "delay", delay):
            result = mod.process_scheduled_campaigns.apply().get()
        assert campaign_id in result["dispatched"]
        delay.assert_any_call(campaign_id, tenant_id=tenant_id)
    finally:
        with Session(sync_engine) as s:
            s.execute(
                text("DELETE FROM newsletter_campaigns WHERE id = :c"),
                {"c": campaign_id},
            )
            s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
            s.commit()


async def test_click_refuses_non_http_destinations(client, campaign):
    """Clicks only ever redirect to http(s), like the drip tracker."""
    res = await client.get(
        f"/api/v1/newsletter/track/click/{campaign['id']}/{campaign['subscriber_id']}",
        params={"url": "javascript:alert(1)"},
    )
    assert res.status_code == 400


async def test_unsubscribe_link_does_not_demand_a_login(client):
    """Recipients are not signed in; a bad token is a 400 page, never a 401."""
    res = await client.get("/api/v1/newsletter/unsubscribe", params={"token": "bad"})
    assert res.status_code != 401
