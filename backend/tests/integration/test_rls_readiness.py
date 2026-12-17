"""RLS phase 4: the runtime role and the readiness check.

Migration 072 creates ``stratum_app`` (NOSUPERUSER NOBYPASSRLS, NOLOGIN until
ops sets a password at cutover) with exactly the privileges the app needs.
``check_rls_readiness`` must report no problems on a fully migrated
database, and must report each prerequisite that is missing.
"""

import pytest
from sqlalchemy import text

pytestmark = [pytest.mark.integration]


def test_runtime_role_exists_without_bypass(sync_engine):
    with sync_engine.connect() as conn:
        row = conn.execute(
            text(
                "SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb "
                "FROM pg_roles WHERE rolname = 'stratum_app'"
            )
        ).one()
    assert tuple(row) == (False, False, False, False)


def test_migrated_database_is_ready(sync_engine):
    from app.db.rls_readiness import check_rls_readiness

    with sync_engine.connect() as conn:
        assert check_rls_readiness(conn) == []


def test_runtime_role_can_only_see_its_tenant(sync_engine):
    """The grants from 072 alone let the role work, inside its tenant only."""
    with sync_engine.connect() as conn, conn.begin() as tx:
        tenant_ids = [
            conn.execute(
                text(
                    "INSERT INTO tenants (name, slug, created_at, updated_at) "
                    "VALUES (:n, :n, now(), now()) RETURNING id"
                ),
                {"n": f"ready-{i}"},
            ).scalar_one()
            for i in (1, 2)
        ]
        for t in tenant_ids:
            conn.execute(
                text(
                    "INSERT INTO notifications (tenant_id, title, message) "
                    "VALUES (:t, 'hi', 'x')"
                ),
                {"t": t},
            )
        conn.execute(text("SET LOCAL ROLE stratum_app"))
        conn.execute(
            text("SELECT set_config('app.tenant_id', :t, true)"),
            {"t": str(tenant_ids[0])},
        )
        visible = (
            conn.execute(
                text(
                    "SELECT DISTINCT tenant_id FROM notifications WHERE tenant_id = ANY(:ids)"
                ),
                {"ids": tenant_ids},
            )
            .scalars()
            .all()
        )
        conn.execute(
            text(
                "INSERT INTO notifications (tenant_id, title, message) "
                "VALUES (:t, 'mine', 'y')"
            ),
            {"t": tenant_ids[0]},
        )
        tx.rollback()
    assert visible == [tenant_ids[0]]


def test_readiness_reports_missing_prerequisites(sync_engine):
    from app.db.rls_readiness import check_rls_readiness

    with sync_engine.connect() as conn, conn.begin() as tx:
        conn.execute(text("ALTER TABLE notifications DISABLE ROW LEVEL SECURITY"))
        conn.execute(
            text("GRANT EXECUTE ON FUNCTION auth_user_tenant(integer) TO PUBLIC")
        )
        conn.execute(text("REVOKE SELECT ON notifications FROM stratum_app"))
        problems = check_rls_readiness(conn)
        tx.rollback()
    joined = "\n".join(problems)
    assert "notifications" in joined and "row-level security" in joined
    assert "auth_user_tenant" in joined and "PUBLIC" in joined
    assert "stratum_app" in joined and "SELECT" in joined


def test_runtime_role_cannot_touch_migration_state(sync_engine):
    with sync_engine.connect() as conn:
        assert not conn.execute(
            text(
                "SELECT has_table_privilege('stratum_app', 'alembic_version', 'UPDATE')"
            )
        ).scalar()


def test_readiness_flags_a_view_that_bypasses_rls(sync_engine):
    from app.db.rls_readiness import check_rls_readiness

    with sync_engine.connect() as conn, conn.begin() as tx:
        conn.execute(
            text("CREATE VIEW leaky_notifications AS SELECT * FROM notifications")
        )
        problems = check_rls_readiness(conn)
        tx.rollback()
    assert any("leaky_notifications" in p and "security_invoker" in p for p in problems)


def test_grant_sql_repairs_lost_privileges(sync_engine):
    """REVOKE_SQL then GRANT_SQL (the --grant command) leaves a ready database."""
    from app.db.rls_readiness import check_rls_readiness
    from app.db.rls_role import GRANT_SQL, REVOKE_SQL

    with sync_engine.connect() as conn, conn.begin() as tx:
        conn.execute(text(REVOKE_SQL))
        assert check_rls_readiness(conn), "revoke should leave problems"
        conn.execute(text(GRANT_SQL))
        problems = check_rls_readiness(conn)
        tx.rollback()
    assert problems == []
