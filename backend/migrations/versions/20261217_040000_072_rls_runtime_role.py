"""Create the restricted runtime role ``stratum_app`` (RLS phase 4).

``audit/RLS-ACTIVATION-PLAN.md`` phase 4. The application will move off the
bootstrap superuser, which bypasses row-level security, onto this role.

* ``NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOINHERIT``: the tenant
  policies apply to everything it runs. A pre-existing role is normalised to
  these attributes when the migrating role can (superuser).
* ``NOLOGIN``: no credential is created or stored here. An operator sets the
  password from the secret store at cutover (runbook in the plan).
* Privileges: ``CONNECT`` on this database, ``USAGE`` on ``public``, DML on
  its tables except ``alembic_version`` (migration state stays with the
  owner), ``USAGE``/``SELECT`` on sequences (enough for ``nextval``), and
  ``EXECUTE`` on the five RLS lookup functions (069, 070/071).
* Default privileges are set FOR the schema owner (the owner of
  ``alembic_version``), so tables later migrations create are granted even if
  a different role runs them.

The SQL is a literal copy of ``app.db.rls_role.GRANT_SQL`` / ``REVOKE_SQL``
(``tests/unit/test_rls_role_sql.py`` fails if they drift).
``scripts/check_rls_readiness.py --grant`` re-runs it, e.g. when this
migration could not create the role (the migrating role lacked CREATEROLE:
it raises a NOTICE and continues; the readiness check reports it).

The role is cluster-wide: use one database cluster per environment, or one
password would apply to several environments.

Production safety: catalog changes only (role, ACLs, default ACLs). GRANT
takes no lock on user tables, so live traffic is not blocked.

``downgrade`` revokes everything granted here but deliberately leaves the
role: it is cluster-wide, other databases (or a running app) may depend on
it, and dropping it would fail or break them. Drop it by hand
(``DROP OWNED BY stratum_app; DROP ROLE stratum_app;`` in each database)
only after the app has been switched back to the owner role.

Revision ID: 072_rls_runtime_role
Revises: 071_rls_entity_tenant_drip
Create Date: 2026-12-17 04:00:00.000000
"""

from alembic import op

# revision identifiers
revision = "072_rls_runtime_role"
down_revision = "071_rls_entity_tenant_drip"
branch_labels = None
depends_on = None

# Literal copies of app.db.rls_role.GRANT_SQL and REVOKE_SQL.
GRANT_SQL = """
DO $grant$
DECLARE
    schema_owner name;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stratum_app') THEN
        IF EXISTS (
            SELECT 1 FROM pg_roles
            WHERE rolname = current_user AND (rolsuper OR rolcreaterole)
        ) THEN
            CREATE ROLE stratum_app NOLOGIN NOSUPERUSER NOBYPASSRLS
                NOCREATEDB NOCREATEROLE NOINHERIT;
        ELSE
            RAISE NOTICE 'Cannot create role stratum_app as %; create it, then run '
                'scripts/check_rls_readiness.py --grant', current_user;
            RETURN;
        END IF;
    ELSIF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = current_user AND rolsuper) THEN
        -- A pre-created role must not carry privileges that defeat RLS.
        ALTER ROLE stratum_app NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    END IF;

    EXECUTE format('GRANT CONNECT ON DATABASE %I TO stratum_app', current_database());
    GRANT USAGE ON SCHEMA public TO stratum_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO stratum_app;
    -- Migration state belongs to the owner, never to the runtime role.
    IF to_regclass('public.alembic_version') IS NOT NULL THEN
        REVOKE ALL ON public.alembic_version FROM stratum_app;
    END IF;
    -- USAGE covers nextval(); no app path calls setval().
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO stratum_app;

    -- Tables and sequences that later migrations create as the schema owner
    -- (the owner of alembic_version) are granted automatically.
    SELECT tableowner INTO schema_owner
    FROM pg_tables WHERE schemaname = 'public' AND tablename = 'alembic_version';
    IF schema_owner IS NOT NULL THEN
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public '
            'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO stratum_app',
            schema_owner);
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public '
            'GRANT USAGE, SELECT ON SEQUENCES TO stratum_app',
            schema_owner);
    END IF;

    GRANT EXECUTE ON FUNCTION public.auth_user_tenant(integer) TO stratum_app;
    GRANT EXECUTE ON FUNCTION public.auth_users_by_email_hash(text) TO stratum_app;
    GRANT EXECUTE ON FUNCTION public.auth_user_membership_tenants(integer)
        TO stratum_app;
    GRANT EXECUTE ON FUNCTION public.auth_api_key_tenant(text) TO stratum_app;
    GRANT EXECUTE ON FUNCTION public.rls_entity_tenant(text, text) TO stratum_app;
END
$grant$;
"""

REVOKE_SQL = """
DO $revoke$
DECLARE
    schema_owner name;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'stratum_app') THEN
        RETURN;
    END IF;
    SELECT tableowner INTO schema_owner
    FROM pg_tables WHERE schemaname = 'public' AND tablename = 'alembic_version';
    IF schema_owner IS NOT NULL THEN
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public '
            'REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM stratum_app',
            schema_owner);
        EXECUTE format(
            'ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA public '
            'REVOKE USAGE, SELECT ON SEQUENCES FROM stratum_app',
            schema_owner);
    END IF;
    REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM stratum_app;
    REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM stratum_app;
    REVOKE ALL ON ALL TABLES IN SCHEMA public FROM stratum_app;
    REVOKE ALL ON SCHEMA public FROM stratum_app;
    EXECUTE format('REVOKE CONNECT ON DATABASE %I FROM stratum_app', current_database());
END
$revoke$;
"""


def upgrade() -> None:
    """Create the role if possible and grant the app's privileges."""
    op.execute(GRANT_SQL)


def downgrade() -> None:
    """Revoke what upgrade granted; leave the cluster-wide role in place."""
    op.execute(REVOKE_SQL)
