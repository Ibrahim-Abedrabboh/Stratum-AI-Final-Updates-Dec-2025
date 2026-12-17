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
3. ``stratum_app`` can SELECT, INSERT, UPDATE and DELETE every app table
   (not ``alembic_version``), use every sequence, use the schema, connect to
   the database, and future tables and sequences are granted by default.
5. Each tenant table has a policy that applies to PUBLIC or the role; no
   view bypasses RLS; the role inherits nothing and owns nothing.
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
        problems.append(
            f"role {APP_ROLE} does not exist (migration 072, or "
            "scripts/check_rls_readiness.py --grant)"
        )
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

    problems.extend(_privilege_problems(conn))
    problems.extend(_policy_role_problems(conn))
    problems.extend(_view_problems(conn))
    problems.extend(_role_hygiene_problems(conn))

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


def _privilege_problems(conn: Connection) -> list[str]:
    """DML on every app table, sequence use, schema, database and defaults."""
    problems = [
        f"role {APP_ROLE} lacks {privilege} on table {table}"
        for table, privilege in conn.execute(
            text("""
                SELECT c.relname, p.priv
                FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE']) AS p(priv)
                WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
                  AND c.relname <> 'alembic_version'
                  AND CASE WHEN c.relkind IN ('r', 'p')
                           THEN NOT has_table_privilege(:r, c.oid, p.priv)
                           ELSE false END
                ORDER BY 1, 2
                """),
            {"r": APP_ROLE},
        )
    ]
    if conn.execute(
        text(
            "SELECT has_table_privilege(:r, 'public.alembic_version', 'UPDATE') "
            "WHERE to_regclass('public.alembic_version') IS NOT NULL"
        ),
        {"r": APP_ROLE},
    ).scalar():
        problems.append(f"role {APP_ROLE} must not be able to change alembic_version")
    problems += [
        f"role {APP_ROLE} lacks USAGE on sequence {seq}"
        for (seq,) in conn.execute(
            text("""
                SELECT c.relname FROM pg_class c
                JOIN pg_namespace n ON n.oid = c.relnamespace
                WHERE n.nspname = 'public' AND c.relkind = 'S'
                  -- CASE: WHERE terms have no guaranteed evaluation order,
                  -- and has_sequence_privilege rejects non-sequences.
                  AND CASE WHEN c.relkind = 'S'
                           THEN NOT has_sequence_privilege(:r, c.oid, 'USAGE')
                           ELSE false END
                ORDER BY 1
                """),
            {"r": APP_ROLE},
        )
    ]
    if not conn.execute(
        text("SELECT has_schema_privilege(:r, 'public', 'USAGE')"), {"r": APP_ROLE}
    ).scalar():
        problems.append(f"role {APP_ROLE} lacks USAGE on schema public")
    if not conn.execute(
        text("SELECT has_database_privilege(:r, current_database(), 'CONNECT')"),
        {"r": APP_ROLE},
    ).scalar():
        problems.append(f"role {APP_ROLE} lacks CONNECT on this database")
    # Tables a later migration creates must be granted automatically.
    defaults = (
        conn.execute(
            text("""
            SELECT d.defaclobjtype
            FROM pg_default_acl d
            JOIN pg_namespace n ON n.oid = d.defaclnamespace
            JOIN pg_tables t ON t.schemaname = 'public'
                            AND t.tablename = 'alembic_version'
            WHERE n.nspname = 'public'
              AND d.defaclrole = (SELECT oid FROM pg_roles WHERE rolname = t.tableowner)
              AND EXISTS (
                  SELECT 1 FROM aclexplode(d.defaclacl) a
                  WHERE a.grantee = (SELECT oid FROM pg_roles WHERE rolname = :r)
              )
            """),
            {"r": APP_ROLE},
        )
        .scalars()
        .all()
    )
    for objtype, label in (("r", "tables"), ("S", "sequences")):
        if objtype not in defaults:
            problems.append(
                f"no default privileges grant future {label} to {APP_ROLE} "
                "for the schema owner"
            )
    return problems


def _policy_role_problems(conn: Connection) -> list[str]:
    """Each tenant table needs a policy that applies to PUBLIC or the role."""
    rows = conn.execute(
        text("""
            SELECT c.relname
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id'
                               AND NOT a.attisdropped
            WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
              AND EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid)
              AND NOT EXISTS (
                  SELECT 1 FROM pg_policy p
                  WHERE p.polrelid = c.oid
                    AND (0 = ANY(p.polroles)
                         OR (SELECT oid FROM pg_roles WHERE rolname = :r)
                            = ANY(p.polroles))
              )
            ORDER BY 1
            """),
        {"r": APP_ROLE},
    ).scalars()
    return [f"no policy on {name} applies to {APP_ROLE}" for name in rows]


def _view_problems(conn: Connection) -> list[str]:
    """Views run as their owner unless security_invoker; matviews have no RLS."""
    rows = conn.execute(text("""
            SELECT c.relname, c.relkind,
                   coalesce('security_invoker=on' = ANY(c.reloptions)
                            OR 'security_invoker=true' = ANY(c.reloptions), false)
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
            ORDER BY 1
            """)).all()
    problems = []
    for name, kind, invoker in rows:
        if kind == "m":
            problems.append(
                f"materialized view {name} has no row-level security; review it"
            )
        elif not invoker:
            problems.append(
                f"view {name} runs as its owner and bypasses RLS; "
                "set security_invoker = on"
            )
    return problems


def _role_hygiene_problems(conn: Connection) -> list[str]:
    """The role inherits nothing and owns nothing (an owner bypasses RLS)."""
    problems = []
    if conn.execute(
        text(
            "SELECT count(*) FROM pg_auth_members m JOIN pg_roles r "
            "ON r.oid = m.member WHERE r.rolname = :r"
        ),
        {"r": APP_ROLE},
    ).scalar():
        problems.append(f"role {APP_ROLE} must not be a member of other roles")
    owned = conn.execute(
        text(
            "SELECT count(*) FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner "
            "WHERE r.rolname = :r"
        ),
        {"r": APP_ROLE},
    ).scalar()
    if owned:
        problems.append(f"role {APP_ROLE} must not own tables ({owned} found)")
    return problems
