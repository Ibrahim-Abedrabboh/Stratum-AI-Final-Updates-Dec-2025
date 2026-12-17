# =============================================================================
# Stratum AI - Runtime role privileges (RLS phase 4)
# =============================================================================
"""
SQL that creates ``stratum_app`` and grants it what the app needs.

Migration 072 runs exactly this SQL (it keeps a literal copy, as migrations
must be self-contained; ``tests/unit/test_rls_role_sql.py`` fails if they
drift). ``scripts/check_rls_readiness.py --grant`` runs it again, which is
how an operator repairs a database where 072 could not create the role
(the migrating role lacked CREATEROLE) or where privileges were lost.

Everything here is idempotent. It never sets a password: LOGIN and the
password are set by an operator at cutover from the secret store.

The role is cluster-wide. Use one database cluster per environment, or the
same password would apply to staging and production.
"""

APP_ROLE = "stratum_app"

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
