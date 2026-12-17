"""B-006: the audit log must not store email addresses or phone numbers.

Decision (2026-12): email and phone are hidden in audit records. Keys that
name an email or phone field are redacted, and email addresses found in any
other string value are masked too, because request bodies put them under
arbitrary keys ("to", "username", "recipients", free text).
"""

from unittest.mock import MagicMock

import pytest

from app.middleware.audit import AuditMiddleware


@pytest.fixture()
def mw() -> AuditMiddleware:
    return AuditMiddleware(MagicMock())


@pytest.mark.parametrize(
    "field",
    [
        "email",
        "Email",
        "user_email",
        "contact_email",
        "emails",
        "phone",
        "phone_number",
        "PhoneNumber",
        "mobile_number",
        "msisdn",
    ],
)
def test_email_and_phone_keys_are_redacted(mw: AuditMiddleware, field: str) -> None:
    result = mw._sanitize_for_audit({field: "a@b.com", "name": "Acme"})
    assert result is not None
    assert result[field] == "[REDACTED]"
    assert result["name"] == "Acme"


def test_nested_email_and_phone_are_redacted(mw: AuditMiddleware) -> None:
    data = {
        "contacts": [
            {"email": "x@y.io", "phone": "+15551234567", "role": "owner"},
        ],
        "profile": {"phone_number": "+962790000000"},
    }
    result = mw._sanitize_for_audit(data)
    assert result is not None
    assert result["contacts"][0]["email"] == "[REDACTED]"
    assert result["contacts"][0]["phone"] == "[REDACTED]"
    assert result["contacts"][0]["role"] == "owner"
    assert result["profile"]["phone_number"] == "[REDACTED]"


def test_email_address_under_other_keys_is_masked(mw: AuditMiddleware) -> None:
    data = {
        "to": "jane.doe@example.com",
        "recipients": ["a@b.com", "ops@acme.co.uk"],
        "note": "forwarded by bob@corp.example today",
        "campaign": "Spring sale",
    }
    result = mw._sanitize_for_audit(data)
    assert result is not None
    blob = repr(result)
    for address in (
        "jane.doe@example.com",
        "a@b.com",
        "ops@acme.co.uk",
        "bob@corp.example",
    ):
        assert address not in blob
    assert result["campaign"] == "Spring sale"
    assert "forwarded by" in result["note"]


def test_non_pii_fields_survive(mw: AuditMiddleware) -> None:
    data = {"country_code": "JO", "budget": 120.5, "status": "active", "count": 3}
    assert mw._sanitize_for_audit(data) == data
