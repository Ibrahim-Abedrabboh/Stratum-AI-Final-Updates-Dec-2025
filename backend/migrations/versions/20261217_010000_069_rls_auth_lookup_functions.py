"""Narrow lookup functions for authentication under row-level security.

RLS activation plan phase 3 (``audit/RLS-ACTIVATION-PLAN.md``).

Authentication has to find a user, membership or API key before it knows the
tenant: login and password reset start from an email, token flows from a user
id kept in Redis, API-key auth from a key hash. Under row-level security with
no tenant context those reads return nothing, so every sign-in would fail.

Instead of a general bypass, each function below answers one question and
returns only identifiers (user id, tenant id). The application then sets the
transaction's tenant context to that tenant and reads the full row through
the normal RLS-enforced path. No function returns another tenant's data.

* ``auth_user_tenant(user_id)``: tenant of one non-deleted user.
* ``auth_users_by_email_hash(email_hash)``: (user_id, tenant_id) of the
  non-deleted users with that email hash (one email may exist in several
  tenants).
* ``auth_user_membership_tenants(user_id)``: tenants where the user has an
  active membership (the tenant switcher).
* ``auth_api_key_tenant(key_hash)``: tenant of the API key with that hash.

Tables are schema-qualified and ``search_path`` is ``pg_catalog, pg_temp``
so no other schema (including a session's temp schema) can shadow them.

``SECURITY DEFINER`` runs them as their owner. Row-level security is
bypassed only if that owner is a superuser or has ``BYPASSRLS``; the
migration owner (``stratum_owner`` from phase 4) must therefore hold
``BYPASSRLS``. ``EXECUTE`` is revoked from ``PUBLIC``; phase 4 grants it to the runtime role.

Production safety: creates functions only. No table is locked or rewritten.
``downgrade`` drops exactly these four functions.

Revision ID: 069_rls_auth_lookup_functions
Revises: 068_rls_close_coverage_gaps
Create Date: 2026-12-17 01:00:00.000000
"""

from alembic import op

# revision identifiers
revision = "069_rls_auth_lookup_functions"
down_revision = "068_rls_close_coverage_gaps"
branch_labels = None
depends_on = None

_COMMON = "LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, pg_temp"

FUNCTIONS = {
    "auth_user_tenant(integer)": f"""
        CREATE OR REPLACE FUNCTION auth_user_tenant(p_user_id integer)
        RETURNS integer {_COMMON} AS $$
            SELECT tenant_id FROM public.users
            WHERE id = p_user_id AND is_deleted = false
        $$;
    """,
    "auth_users_by_email_hash(text)": f"""
        CREATE OR REPLACE FUNCTION auth_users_by_email_hash(p_email_hash text)
        RETURNS TABLE (user_id integer, tenant_id integer) {_COMMON} AS $$
            SELECT id, tenant_id FROM public.users
            WHERE email_hash = p_email_hash AND is_deleted = false
            ORDER BY id
        $$;
    """,
    "auth_user_membership_tenants(integer)": f"""
        CREATE OR REPLACE FUNCTION auth_user_membership_tenants(p_user_id integer)
        RETURNS TABLE (tenant_id integer) {_COMMON} AS $$
            SELECT tenant_id FROM public.user_tenant_memberships
            WHERE user_id = p_user_id AND is_active = true
            ORDER BY tenant_id
        $$;
    """,
    "auth_api_key_tenant(text)": f"""
        CREATE OR REPLACE FUNCTION auth_api_key_tenant(p_key_hash text)
        RETURNS integer {_COMMON} AS $$
            SELECT tenant_id FROM public.api_keys WHERE key_hash = p_key_hash
        $$;
    """,
}


def upgrade() -> None:
    """Create the lookup functions and keep them off PUBLIC."""
    for signature, ddl in FUNCTIONS.items():
        op.execute(ddl)
        op.execute(f"REVOKE ALL ON FUNCTION {signature} FROM PUBLIC")


def downgrade() -> None:
    """Drop the lookup functions."""
    for signature in FUNCTIONS:
        op.execute(f"DROP FUNCTION IF EXISTS {signature}")
