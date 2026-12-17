"""Drip open/click tracking and unsubscribe reach their rows under RLS.

Recipients are never signed in, so these routes have no tenant in context.
Under row-level security (STRATUM_TEST_RLS=1, as in CI) they must scope to
the tenant named by the signed unsubscribe token, or to the execution
record's own tenant, or opt-outs and engagement are silently lost.
"""

import uuid

import pytest
import pytest_asyncio
from sqlalchemy import text

pytestmark = [pytest.mark.integration, pytest.mark.asyncio]


@pytest_asyncio.fixture
async def drip(db_session, test_tenant) -> dict:
    t = test_tenant["id"]
    seq, ver, enr, exe = (f"{p}-{uuid.uuid4().hex[:8]}" for p in "svex")
    recipient_hash = uuid.uuid4().hex
    await db_session.execute(
        text(
            "INSERT INTO drip_sequences (id, tenant_id, name, trigger_type) "
            "VALUES (:s, :t, 'Welcome', 'manual')"
        ),
        {"s": seq, "t": t},
    )
    await db_session.execute(
        text(
            "INSERT INTO drip_sequence_versions (id, tenant_id, sequence_id, version, "
            "trigger_type, entry_node_id) VALUES (:v, :t, :s, 1, 'manual', 'n1')"
        ),
        {"v": ver, "t": t, "s": seq},
    )
    await db_session.execute(
        text(
            "INSERT INTO drip_enrollments (id, tenant_id, sequence_id, version_id, "
            "recipient_hash, recipient_email, entry_trigger, status) "
            "VALUES (:e, :t, :s, :v, :h, 'enc', 'manual', 'active')"
        ),
        {"e": enr, "t": t, "s": seq, "v": ver, "h": recipient_hash},
    )
    await db_session.execute(
        text(
            "INSERT INTO drip_execution_logs (id, tenant_id, sequence_id, "
            "recipient_email, node_type, status) "
            "VALUES (:x, :t, :s, 'enc', 'email', 'sent')"
        ),
        {"x": exe, "t": t, "s": seq},
    )
    return {"tenant_id": t, "enrollment": enr, "execution": exe, "hash": recipient_hash}


async def _row(db_session, sql, **params):
    await db_session.execute(text("RESET ROLE"))
    return (await db_session.execute(text(sql), params)).one()


async def test_open_pixel_stamps_the_execution(client, db_session, drip):
    res = await client.get(f"/api/v1/drip-campaigns/track/open/{drip['execution']}")
    assert res.status_code == 200
    row = await _row(
        db_session,
        "SELECT opened_at, status FROM drip_execution_logs WHERE id = :i",
        i=drip["execution"],
    )
    assert row.opened_at is not None and row.status == "opened"


async def test_click_stamps_the_execution(client, db_session, drip):
    res = await client.get(
        f"/api/v1/drip-campaigns/track/click/{drip['execution']}",
        params={"url": "https://example.com/"},
    )
    assert res.status_code == 302
    row = await _row(
        db_session,
        "SELECT clicked_at FROM drip_execution_logs WHERE id = :i",
        i=drip["execution"],
    )
    assert row.clicked_at is not None


async def test_unsubscribe_cancels_the_enrollment(client, db_session, drip):
    from app.services.drip.render import sign_unsubscribe_token

    token = sign_unsubscribe_token(drip["tenant_id"], drip["hash"])
    res = await client.get(
        "/api/v1/drip-campaigns/unsubscribe", params={"token": token}
    )
    assert res.status_code == 200, res.text
    row = await _row(
        db_session,
        "SELECT status, cancel_reason FROM drip_enrollments WHERE id = :i",
        i=drip["enrollment"],
    )
    assert row.status != "active"
