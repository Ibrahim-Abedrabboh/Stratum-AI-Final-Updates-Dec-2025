"""Pacing alerts never write recipient addresses or phone numbers to logs.

Recipients are now looked up from users' encrypted profiles at send time,
so any address fragment in a log line is decrypted personal data.
A WhatsApp API rejection for one recipient must not stop the others.
"""

import smtplib
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.services.pacing import alert_service as mod
from app.services.whatsapp_client import WhatsAppAPIError

EMAIL = "jo@acme.com"
PHONE = "+15550001234"


def _alert():
    return SimpleNamespace(
        id=uuid.uuid4(),
        severity=SimpleNamespace(value="warning"),
        title="Spend behind",
        message="Spend is behind plan",
        deviation_pct=-20.0,
        days_remaining=5,
        current_value=1.0,
        target_value=2.0,
        projected_value=1.5,
        mtd_actual=100.0,
        mtd_expected=120.0,
        projected_eom=900.0,
        pacing_date=None,
        alert_type=SimpleNamespace(value="underpacing_spend"),
    )


def _logged(logger: MagicMock) -> str:
    return " ".join(repr(c) for c in logger.mock_calls)


def _service():
    return mod.AlertNotificationService(MagicMock(), tenant_id=1)


@pytest.mark.asyncio
@pytest.mark.parametrize("outcome", ["sent", "failed", "error"])
async def test_email_logs_carry_no_address(outcome):
    email_service = MagicMock()
    email_service._create_message.return_value = MagicMock()
    if outcome == "error":
        email_service._send_email.side_effect = smtplib.SMTPException(
            f"refused {EMAIL}"
        )
    else:
        email_service._send_email.return_value = outcome == "sent"

    with (
        patch.object(mod, "get_email_service", return_value=email_service),
        patch.object(mod, "logger") as logger,
    ):
        await _service().send_email_notification(_alert(), [EMAIL])

    assert logger.mock_calls, "expected the send to be logged"
    assert EMAIL not in _logged(logger)
    assert "jo@" not in _logged(logger)


@pytest.mark.asyncio
async def test_whatsapp_rejection_does_not_stop_other_recipients_or_leak_numbers():
    client = MagicMock()
    client.send_text_message = AsyncMock(
        side_effect=[WhatsAppAPIError("recipient rejected"), None]
    )
    other = "+15550009876"

    with (
        patch.object(mod, "is_whatsapp_configured", return_value=True),
        patch.object(mod, "get_whatsapp_client", return_value=client),
        patch.object(mod, "logger") as logger,
    ):
        result = await _service().send_whatsapp_notification(_alert(), [PHONE, other])

    assert result is False
    assert client.send_text_message.await_count == 2
    logged = _logged(logger)
    assert "+1555" not in logged
    assert PHONE not in logged and other not in logged


def test_smtp_refusal_is_logged_without_the_address():
    from app.services import email_service as email_mod

    service = email_mod.EmailService.__new__(email_mod.EmailService)
    service.use_ssl = False
    service.use_tls = False
    service.host, service.port = "smtp.example.com", 25
    service.user, service.password = "u", "p"
    service.from_address = "noreply@example.com"

    smtp = MagicMock()
    smtp.__enter__.return_value = smtp
    smtp.sendmail.side_effect = smtplib.SMTPRecipientsRefused(
        {"a.person@example.com": (550, b"no such user")}
    )
    with (
        patch.object(email_mod.smtplib, "SMTP", return_value=smtp),
        patch.object(email_mod, "logger") as logger,
    ):
        assert service._send_smtp("a.person@example.com", MagicMock()) is False

    logged = _logged(logger)
    assert "a.person@example.com" not in logged
    assert "a.person" not in logged
