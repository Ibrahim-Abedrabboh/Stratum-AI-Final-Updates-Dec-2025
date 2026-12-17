"""RLS phases 2-3: every tenant table has a policy, and the policies hold.

The isolation tests switch to a throwaway NOSUPERUSER NOBYPASSRLS role with
``SET LOCAL ROLE`` inside a rolled-back transaction, because the CI database
user is a superuser and superusers bypass row-level security. Everything,
the role included, is rolled back at the end of each test.
"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from app.db import tenant_context as tc

pytestmark = [pytest.mark.integration]

# Tables with a tenant_id column that are deliberately not tenant-isolated.
# Adding a table here needs a written reason and a review.
EXEMPT_TABLES: dict[str, str] = {}

_PROBE_ROLE = "stratum_rls_probe"


def test_every_tenant_table_has_rls_and_a_policy(sync_engine):
    with sync_engine.connect() as conn:
        rows = conn.execute(text("""
                SELECT c.relname,
                       c.relrowsecurity,
                       c.relforcerowsecurity,
                       (SELECT count(*) FROM pg_policies p
                         WHERE p.schemaname = 'public'
                           AND p.tablename = c.relname) AS policies
                FROM pg_attribute a
                JOIN pg_class c ON c.oid = a.attrelid
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public'
                  AND c.relkind IN ('r', 'p')
                  AND a.attname = 'tenant_id'
                  AND NOT a.attisdropped
                ORDER BY c.relname
                """)).all()

    assert len(rows) > 50, "expected the full migrated schema"
    missing = [
        r.relname
        for r in rows
        if r.relname not in EXEMPT_TABLES
        and not (r.relrowsecurity and r.relforcerowsecurity and r.policies > 0)
    ]
    assert missing == [], f"tenant tables without enforced RLS: {missing}"


@pytest.fixture()
def rls(sync_engine):
    """A transaction holding two tenants' rows, ready to switch to the probe role."""
    conn = sync_engine.connect()
    tx = conn.begin()
    try:
        ids = []
        for slug in ("rls-a", "rls-b"):
            ids.append(
                conn.execute(
                    text(
                        "INSERT INTO tenants (name, slug, created_at, updated_at) "
                        "VALUES (:n, :s, now(), now()) RETURNING id"
                    ),
                    {"n": slug, "s": f"{slug}-probe"},
                ).scalar_one()
            )
        for tid in ids:
            conn.execute(
                text(
                    "INSERT INTO notifications (tenant_id, title, message) "
                    "VALUES (:t, 'hello', 'private to tenant')"
                ),
                {"t": tid},
            )
        conn.execute(
            text(
                "INSERT INTO changelog_entries (version, title, description) "
                "VALUES ('9.9.9', 'global', 'everyone sees this')"
            )
        )
        conn.execute(text(f"CREATE ROLE {_PROBE_ROLE} NOSUPERUSER NOBYPASSRLS"))
        conn.execute(text(f"GRANT USAGE ON SCHEMA public TO {_PROBE_ROLE}"))
        conn.execute(
            text(
                "GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES "
                f"IN SCHEMA public TO {_PROBE_ROLE}"
            )
        )
        conn.execute(
            text(f"GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO {_PROBE_ROLE}")
        )
        conn.execute(text(f"SET LOCAL ROLE {_PROBE_ROLE}"))
        tenant_token = tc.set_current_tenant(None)
        flag_token = tc._superadmin_verified.set(False)
        try:
            yield conn, ids[0], ids[1]
        finally:
            tc._superadmin_verified.reset(flag_token)
            tc.reset_current_tenant(tenant_token)
    finally:
        tx.rollback()
        conn.close()


def _scope(conn, tenant_id, superadmin=False):
    # The app owns these settings and re-applies them from its context before
    # each statement (RLS phase 3), so the test sets the context, not raw GUCs.
    tc.set_current_tenant(tenant_id)
    tc._superadmin_verified.set(superadmin)
    conn.execute(
        text(
            "SELECT set_config('app.tenant_id', :t, true), "
            "set_config('app.is_superadmin', :s, true)"
        ),
        {
            "t": "" if tenant_id is None else str(tenant_id),
            "s": str(superadmin).lower(),
        },
    )


def _count(conn, sql, **params):
    return conn.execute(text(sql), params).scalar_one()


def test_no_tenant_context_sees_no_rows(rls):
    conn, _a, _b = rls
    _scope(conn, None)
    assert _count(conn, "SELECT count(*) FROM notifications") == 0


def test_tenant_sees_only_its_own_rows(rls):
    conn, a, b = rls
    _scope(conn, a)
    assert (
        _count(conn, "SELECT count(*) FROM notifications WHERE tenant_id = :b", b=b)
        == 0
    )
    assert (
        _count(conn, "SELECT count(*) FROM notifications WHERE tenant_id = :a", a=a)
        == 1
    )


def test_tenant_cannot_change_or_delete_other_tenant_rows(rls):
    conn, a, b = rls
    _scope(conn, a)
    updated = conn.execute(
        text("UPDATE notifications SET title = 'pwned' WHERE tenant_id = :b"), {"b": b}
    ).rowcount
    deleted = conn.execute(
        text("DELETE FROM notifications WHERE tenant_id = :b"), {"b": b}
    ).rowcount
    assert (updated, deleted) == (0, 0)


def test_tenant_cannot_write_rows_for_another_tenant(rls):
    conn, a, b = rls
    _scope(conn, a)
    savepoint = conn.begin_nested()
    with pytest.raises(DBAPIError, match="row-level security"):
        conn.execute(
            text(
                "INSERT INTO notifications (tenant_id, title, message) "
                "VALUES (:b, 'x', 'y')"
            ),
            {"b": b},
        )
    savepoint.rollback()
    savepoint = conn.begin_nested()
    with pytest.raises(DBAPIError, match="row-level security"):
        conn.execute(
            text("UPDATE notifications SET tenant_id = :b WHERE tenant_id = :a"),
            {"a": a, "b": b},
        )
    savepoint.rollback()


def test_verified_superadmin_sees_all_tenants(rls):
    conn, a, b = rls
    _scope(conn, None, superadmin=True)
    assert (
        _count(
            conn,
            "SELECT count(*) FROM notifications WHERE tenant_id IN (:a, :b)",
            a=a,
            b=b,
        )
        == 2
    )


def test_global_changelog_is_readable_but_not_writable_by_tenants(rls):
    conn, a, _b = rls
    _scope(conn, a)
    assert (
        _count(conn, "SELECT count(*) FROM changelog_entries WHERE tenant_id IS NULL")
        >= 1
    )
    changed = conn.execute(
        text("UPDATE changelog_entries SET title = 'x' WHERE tenant_id IS NULL")
    ).rowcount
    assert changed == 0
