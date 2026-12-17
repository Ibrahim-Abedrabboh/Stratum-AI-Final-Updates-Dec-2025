"""RLS phase 3: pre-authentication lookups (migration 069).

Under a NOSUPERUSER NOBYPASSRLS role with no tenant context, the users table
shows nothing, but the lookup functions still answer their one question with
identifiers only.
"""

import uuid

import pytest
from sqlalchemy import text

pytestmark = [pytest.mark.integration]

_ROLE = "stratum_rls_lookup_probe"


@pytest.fixture()
def probe(sync_engine):
    conn = sync_engine.connect()
    tx = conn.begin()
    try:
        tenants = [
            conn.execute(
                text(
                    "INSERT INTO tenants (name, slug, created_at, updated_at) "
                    "VALUES (:n, :n, now(), now()) RETURNING id"
                ),
                {"n": f"lookup-{i}"},
            ).scalar_one()
            for i in (1, 2)
        ]
        users = [
            conn.execute(
                text(
                    "INSERT INTO users (tenant_id, email, email_hash, password_hash, "
                    "role, is_active, is_verified, is_deleted, created_at, updated_at) "
                    "VALUES (:t, 'enc', 'same-hash', 'x', 'analyst', true, true, false, "
                    "now(), now()) RETURNING id"
                ),
                {"t": t},
            ).scalar_one()
            for t in tenants
        ]
        conn.execute(
            text(
                "INSERT INTO user_tenant_memberships "
                "(user_id, tenant_id, role, is_default, is_active, created_at, updated_at) "
                "VALUES (:u, :t, 'analyst', true, true, now(), now())"
            ),
            {"u": users[0], "t": tenants[0]},
        )
        conn.execute(text(f"CREATE ROLE {_ROLE} NOSUPERUSER NOBYPASSRLS"))
        conn.execute(text(f"GRANT USAGE ON SCHEMA public TO {_ROLE}"))
        conn.execute(text(f"GRANT SELECT ON ALL TABLES IN SCHEMA public TO {_ROLE}"))
        conn.execute(
            text(f"GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO {_ROLE}")
        )
        conn.execute(text(f"SET LOCAL ROLE {_ROLE}"))
        yield conn, tenants, users
    finally:
        tx.rollback()
        conn.close()


def test_users_table_is_invisible_without_context(probe):
    conn, _, _ = probe
    assert conn.execute(text("SELECT count(*) FROM users")).scalar_one() == 0


def test_user_tenant_lookup(probe):
    conn, tenants, users = probe
    got = conn.execute(text("SELECT auth_user_tenant(:u)"), {"u": users[1]}).scalar()
    assert got == tenants[1]
    assert conn.execute(text("SELECT auth_user_tenant(-1)")).scalar() is None


def test_email_hash_lookup_returns_only_ids(probe):
    conn, tenants, users = probe
    rows = conn.execute(
        text("SELECT * FROM auth_users_by_email_hash('same-hash')")
    ).all()
    assert [tuple(r) for r in rows] == list(zip(users, tenants))
    assert list(rows[0]._fields) == ["user_id", "tenant_id"]


def test_membership_lookup(probe):
    conn, tenants, users = probe
    rows = conn.execute(
        text("SELECT tenant_id FROM auth_user_membership_tenants(:u)"),
        {"u": users[0]},
    ).all()
    assert [r.tenant_id for r in rows] == [tenants[0]]


def test_functions_are_not_executable_by_public(sync_engine):
    with sync_engine.connect() as conn:
        rows = conn.execute(
            text(
                "SELECT p.proname, has_function_privilege('public', p.oid, 'EXECUTE') "
                "AS public_exec FROM pg_proc p WHERE p.proname LIKE 'auth\\_%'"
            )
        ).all()
    assert {r.proname for r in rows} >= {
        "auth_user_tenant",
        "auth_users_by_email_hash",
        "auth_user_membership_tenants",
        "auth_api_key_tenant",
    }
    assert not any(r.public_exec for r in rows)


def test_entity_lookup_is_allow_listed(probe):
    """Migration 070: tenant of an allow-listed entity, NULL for anything else."""
    conn, tenants, _ = probe
    conn.execute(text("RESET ROLE"))
    action_id = conn.execute(
        text(
            "INSERT INTO fact_actions_queue (id, tenant_id, date, action_type, "
            "entity_type, entity_id, platform, action_json, status, created_at) "
            "VALUES (gen_random_uuid(), :t, current_date, 'budget_decrease', "
            "'campaign', 'c1', 'meta', '{}', 'queued', now()) RETURNING id"
        ),
        {"t": tenants[1]},
    ).scalar_one()
    conn.execute(text(f"SET LOCAL ROLE {_ROLE}"))

    def lookup(kind, entity_id):
        return conn.execute(
            text("SELECT rls_entity_tenant(:k, :i)"), {"k": kind, "i": str(entity_id)}
        ).scalar()

    assert lookup("action", action_id) == tenants[1]
    assert lookup("users", action_id) is None  # not on the allow-list
    assert lookup("action", "not-a-uuid") is None
    assert lookup("action", "00000000-0000-0000-0000-000000000000") is None


def test_whatsapp_lookup_fails_closed_on_an_ambiguous_wamid(probe):
    """wamid is not unique: one tenant -> that tenant; two tenants -> NULL."""
    conn, tenants, _ = probe
    conn.execute(text("RESET ROLE"))
    for t, wamid in (
        (tenants[0], "wamid.SAME"),
        (tenants[0], "wamid.SAME"),
        (tenants[0], "wamid.X"),
        (tenants[1], "wamid.X"),
    ):
        contact = conn.execute(
            text(
                "INSERT INTO whatsapp_contacts (tenant_id, phone_number, country_code, "
                "created_at, updated_at) VALUES (:t, :p, 'US', now(), now()) "
                "RETURNING id"
            ),
            {"t": t, "p": f"+1555{uuid.uuid4().int % 10**7:07d}"},
        ).scalar_one()
        conn.execute(
            text(
                "INSERT INTO whatsapp_messages (tenant_id, contact_id, message_type, "
                "direction, status, wamid, created_at) VALUES (:t, :c, 'text', "
                "'outbound', 'sent', :w, now())"
            ),
            {"t": t, "c": contact, "w": wamid},
        )
    conn.execute(text(f"SET LOCAL ROLE {_ROLE}"))

    def lookup(wamid):
        return conn.execute(
            text("SELECT rls_entity_tenant('whatsapp_message', :w)"), {"w": wamid}
        ).scalar()

    assert lookup("wamid.SAME") == tenants[0]
    assert lookup("wamid.X") is None
    assert lookup("wamid.MISSING") is None
