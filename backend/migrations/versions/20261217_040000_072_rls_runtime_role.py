"""Create the restricted runtime role ``stratum_app`` (RLS phase 4).

``audit/RLS-ACTIVATION-PLAN.md`` phase 4. The application will move off the
bootstrap superuser, which bypasses row-level security, onto this role:

* ``NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE``: the tenant policies
  apply to every query it runs.
* ``NOLOGIN``: no credential is created or stored here. At cutover an
  operator sets the password from the secret store
  (``ALTER ROLE stratum_app LOGIN PASSWORD ...``), per the runbook in the plan.
* Privileges are exactly what the app needs: ``USAGE`` on ``public``, DML on
  its tables, sequence use, and ``EXECUTE`` on the five RLS lookup functions
  (069, 070/071), which are otherwise closed to ``PUBLIC``.
* Default privileges make tables and sequences that later migrations create
  (as the role running this one) available to ``stratum_app`` too.

The role running migrations stays the owner and must be a superuser or hold
``BYPASSRLS`` so the ``SECURITY DEFINER`` lookups can read across tenants.
``app.db.rls_readiness.check_rls_readiness`` verifies all of this.

If the role running this migration cannot create roles, the role is not
created and a NOTICE is raised; the readiness check then reports it. Nothing
else fails, and the app keeps working on its current role.

Production safety: creates a role and grants privileges. No table is locked
for longer than the GRANT itself or rewritten, and no data changes.
``downgrade`` revokes everything granted here and drops the role. Run it
only after the app has been switched back off ``stratum_app``.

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

ROLE = "stratum_app"

LOOKUP_FUNCTIONS = (
    "auth_user_tenant(integer)",
    "auth_users_by_email_hash(text)",
    "auth_user_membership_tenants(integer)",
    "auth_api_key_tenant(text)",
    "rls_entity_tenant(text, text)",
)


def upgrade() -> None:
    """Create the role if possible and grant the app's privileges."""
    op.execute(f"""
        DO $$
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{ROLE}') THEN
                IF EXISTS (
                    SELECT 1 FROM pg_roles
                    WHERE rolname = current_user AND (rolsuper OR rolcreaterole)
                ) THEN
                    CREATE ROLE {ROLE} NOLOGIN NOSUPERUSER NOBYPASSRLS
                        NOCREATEDB NOCREATEROLE NOINHERIT;
                ELSE
                    RAISE NOTICE 'Cannot create role {ROLE} as %; '
                        'create it separately (see audit/RLS-ACTIVATION-PLAN.md)',
                        current_user;
                    RETURN;
                END IF;
            END IF;

            GRANT USAGE ON SCHEMA public TO {ROLE};
            GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
                TO {ROLE};
            GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO {ROLE};
            ALTER DEFAULT PRIVILEGES IN SCHEMA public
                GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {ROLE};
            ALTER DEFAULT PRIVILEGES IN SCHEMA public
                GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO {ROLE};
        END $$;
        """)
    for signature in LOOKUP_FUNCTIONS:
        op.execute(f"""
            DO $$
            BEGIN
                IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{ROLE}') THEN
                    GRANT EXECUTE ON FUNCTION {signature} TO {ROLE};
                END IF;
            END $$;
            """)


def downgrade() -> None:
    """Revoke what upgrade granted and drop the role."""
    op.execute(f"""
        DO $$
        BEGIN
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{ROLE}') THEN
                ALTER DEFAULT PRIVILEGES IN SCHEMA public
                    REVOKE SELECT, INSERT, UPDATE, DELETE ON TABLES FROM {ROLE};
                ALTER DEFAULT PRIVILEGES IN SCHEMA public
                    REVOKE USAGE, SELECT, UPDATE ON SEQUENCES FROM {ROLE};
                REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM {ROLE};
                REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM {ROLE};
                REVOKE ALL ON ALL TABLES IN SCHEMA public FROM {ROLE};
                REVOKE ALL ON SCHEMA public FROM {ROLE};
                DROP ROLE {ROLE};
            END IF;
        END $$;
        """)
