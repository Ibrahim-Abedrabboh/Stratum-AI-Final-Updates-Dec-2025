"""WhatsApp webhook handlers under RLS, and no phone numbers in logs.

Meta's signed webhook carries no tenant. Status updates name a message by
its wamid; under row-level security (STRATUM_TEST_RLS=1, as in CI) the
handler must act inside that message's tenant or delivery states are lost.
"""

from unittest.mock import patch

import pytest
import pytest_asyncio
from sqlalchemy import text

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


@pytest_asyncio.fixture
async def message(db_session, test_tenant) -> str:
    contact = (
        await db_session.execute(
            text(
                "INSERT INTO whatsapp_contacts (tenant_id, phone_number, country_code, "
                "created_at, updated_at) VALUES (:t, '+15550001111', 'US', now(), now()) "
                "RETURNING id"
            ),
            {"t": test_tenant["id"]},
        )
    ).scalar_one()
    await db_session.execute(
        text(
            "INSERT INTO whatsapp_messages (tenant_id, contact_id, message_type, "
            "direction, status, wamid, created_at) VALUES "
            "(:t, :c, 'text', 'outbound', 'sent', 'wamid.TEST1', now())"
        ),
        {"t": test_tenant["id"], "c": contact},
    )
    return "wamid.TEST1"


async def _as_app_role(db_session):
    from tests.integration.conftest import RLS_APP_ROLE, RLS_ENFORCED

    if RLS_ENFORCED:
        await db_session.execute(text(f"SET LOCAL ROLE {RLS_APP_ROLE}"))


async def test_status_update_reaches_its_message(db_session, message):
    from app.api.v1.endpoints import whatsapp as mod

    await _as_app_role(db_session)
    updated = await mod._handle_status_updates(
        db_session,
        {
            "statuses": [
                {"id": message, "status": "delivered", "timestamp": "1700000000"}
            ]
        },
    )
    assert updated == 1
    await db_session.execute(text("RESET ROLE"))
    status = (
        await db_session.execute(
            text("SELECT status FROM whatsapp_messages WHERE wamid = :w"),
            {"w": message},
        )
    ).scalar_one()
    assert status == "delivered"


async def test_inbound_log_does_not_contain_the_phone_number(db_session):
    from app.api.v1.endpoints import whatsapp as mod

    with patch.object(mod.logger, "warning") as warn:
        await mod._handle_inbound_messages(
            db_session,
            {"messages": [{"id": "wamid.IN1", "from": "15550002222", "type": "text"}]},
        )
    assert "15550002222" not in repr(warn.call_args_list)
