# =============================================================================
# Stratum AI - Row-level security readiness check (RLS phase 4)
# =============================================================================
"""
Verify a database is ready for the app to run as the restricted role.

Run against the target database before pointing ``DATABASE_URL`` at
``stratum_app`` (``scripts/check_rls_readiness.py``), and in CI. It returns a
list of human-readable problems; an empty list means ready.

Checks:

1. ``stratum_app`` exists and is not a superuser, cannot bypass RLS, and
   cannot create roles or databases.
2. Every table with a ``tenant_id`` column has row-level security enabled
   and forced, and at least one policy.
3. ``stratum_app`` can SELECT, INSERT, UPDATE and DELETE every such table.
4. Each RLS lookup function exists, is ``SECURITY DEFINER``, is owned by a
   role that can read across tenants (superuser or ``BYPASSRLS``), is
   executable by ``stratum_app``, and is not executable by ``PUBLIC``.
"""

from __future__ import annotations

from sqlalchemy import text
from sqlalchemy.engine import Connection

APP_ROLE = "stratum_app"

LOOKUP_FUNCTIONS = (
    "auth_user_tenant(integer)",
    "auth_users_by_email_hash(text)",
    "auth_user_membership_tenants(integer)",
    "auth_api_key_tenant(text)",
    "rls_entity_tenant(text,text)",
)

_PRIVILEGES = ("SELECT", "INSERT", "UPDATE", "DELETE")


def check_rls_readiness(conn: Connection) -> list[str]:
    """Return every problem that would break or weaken the app under RLS."""
    problems: list[str] = []

    role = conn.execute(
        text(
            "SELECT rolsuper, rolbypassrls, rolcreaterole, rolcreatedb "
            "FROM pg_roles WHERE rolname = :r"
        ),
        {"r": APP_ROLE},
    ).one_or_none()
    if role is None:
        problems.append(f"role {APP_ROLE} does not exist (migration 072)")
        return problems
    for flag, name in zip(role, ("SUPERUSER", "BYPASSRLS", "CREATEROLE", "CREATEDB")):
        if flag:
            problems.append(f"role {APP_ROLE} must not have {name}")

    tables = conn.execute(text("""
            SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity,
                   (SELECT count(*) FROM pg_policies p
                     WHERE p.schemaname = 'public' AND p.tablename = c.relname)
            FROM pg_attribute a
            JOIN pg_class c ON c.oid = a.attrelid
            JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
              AND a.attname = 'tenant_id' AND NOT a.attisdropped
            ORDER BY c.relname
            """)).all()
    for name, enabled, forced, policies in tables:
        if not (enabled and forced and policies):
            problems.append(
                f"table {name} has a tenant_id but no enforced row-level security"
            )
        missing = [
            p
            for p in _PRIVILEGES
            if not conn.execute(
                text("SELECT has_table_privilege(:r, :t, :p)"),
                {"r": APP_ROLE, "t": f"public.{name}", "p": p},
            ).scalar()
        ]
        if missing:
            problems.append(
                f"role {APP_ROLE} lacks {', '.join(missing)} on table {name}"
            )

    for signature in LOOKUP_FUNCTIONS:
        fn = conn.execute(
            text("""
                SELECT p.prosecdef, o.rolsuper OR o.rolbypassrls,
                       has_function_privilege(:r, p.oid, 'EXECUTE'),
                       has_function_privilege('public', p.oid, 'EXECUTE')
                FROM pg_proc p JOIN pg_roles o ON o.oid = p.proowner
                WHERE p.oid = to_regprocedure(:sig)
                """),
            {"r": APP_ROLE, "sig": f"public.{signature}"},
        ).one_or_none()
        if fn is None:
            problems.append(f"lookup function {signature} does not exist")
            continue
        definer, owner_bypasses, app_can, public_can = fn
        if not definer:
            problems.append(f"lookup function {signature} is not SECURITY DEFINER")
        if not owner_bypasses:
            problems.append(
                f"owner of {signature} cannot bypass RLS: every lookup would "
                "find nothing and sign-in would fail (grant it BYPASSRLS)"
            )
        if not app_can:
            problems.append(f"role {APP_ROLE} cannot EXECUTE {signature}")
        if public_can:
            problems.append(f"PUBLIC can EXECUTE {signature}; revoke it")

    return problems
