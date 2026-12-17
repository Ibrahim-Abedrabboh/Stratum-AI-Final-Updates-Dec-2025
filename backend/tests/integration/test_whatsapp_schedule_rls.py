"""The scheduled-WhatsApp sweep finds due messages in every tenant under RLS."""

import uuid
from datetime import UTC, datetime, timedelta
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import text
from sqlalchemy.orm import Session

pytestmark = [pytest.mark.integration]


@pytest.fixture
def due_message(sync_engine):
    with Session(sync_engine) as s:
        tenant_id = s.execute(
            text(
                "INSERT INTO tenants (name, slug, created_at, updated_at) "
                "VALUES ('WA', :slug, now(), now()) RETURNING id"
            ),
            {"slug": f"wa-{uuid.uuid4().hex[:8]}"},
        ).scalar_one()
        contact_id = s.execute(
            text(
                "INSERT INTO whatsapp_contacts (tenant_id, phone_number, country_code, "
                "created_at, updated_at) VALUES (:t, '+15550003333', 'US', now(), now()) "
                "RETURNING id"
            ),
            {"t": tenant_id},
        ).scalar_one()
        message_id = s.execute(
            text(
                "INSERT INTO whatsapp_messages (tenant_id, contact_id, message_type, "
                "direction, status, scheduled_at, created_at) VALUES "
                "(:t, :c, 'text', 'outbound', 'pending', :due, now()) RETURNING id"
            ),
            {
                "t": tenant_id,
                "c": contact_id,
                "due": datetime.now(UTC) - timedelta(minutes=1),
            },
        ).scalar_one()
        s.commit()
    yield {"tenant_id": tenant_id, "message_id": message_id}
    with Session(sync_engine) as s:
        s.execute(
            text("DELETE FROM whatsapp_messages WHERE id = :i"), {"i": message_id}
        )
        s.execute(
            text("DELETE FROM whatsapp_contacts WHERE id = :i"), {"i": contact_id}
        )
        s.execute(text("DELETE FROM tenants WHERE id = :t"), {"t": tenant_id})
        s.commit()


def test_sweep_dispatches_due_messages(due_message):
    from app.workers.tasks import whatsapp as mod

    delay = MagicMock()
    with patch.object(mod.send_whatsapp_message, "delay", delay):
        mod.process_scheduled_whatsapp_messages.apply().get()

    sent = [c.kwargs for c in delay.call_args_list]
    assert {
        "tenant_id": due_message["tenant_id"],
        "message_id": due_message["message_id"],
        "contact_phone": "+15550003333",
    }.items() <= next(
        k for k in sent if k.get("message_id") == due_message["message_id"]
    ).items()
