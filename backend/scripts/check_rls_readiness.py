"""Check a database is ready for the app to run as stratum_app (RLS phase 4).

Usage (from backend/, with MIGRATION_DATABASE_URL or DATABASE_URL_SYNC
pointing at the target database as its owner):

    python scripts/check_rls_readiness.py           # check only (read-only)
    python scripts/check_rls_readiness.py --grant   # (re)apply 072's grants, then check

Exits 0 when ready, 1 with one line per problem otherwise. ``--grant`` runs
the idempotent SQL from ``app.db.rls_role`` (migration 072's grants): use it
when 072 could not create the role, or privileges were lost. It never sets a
password.
"""

import sys

from sqlalchemy import create_engine, text


def main() -> int:
    """Run the readiness check against the configured database."""
    from app.core.config import settings
    from app.db.rls_readiness import check_rls_readiness
    from app.db.rls_role import GRANT_SQL

    engine = create_engine(settings.alembic_database_url)
    try:
        if "--grant" in sys.argv[1:]:
            with engine.begin() as conn:
                # text() escapes the % in format() for the DBAPI.
                conn.execute(text(GRANT_SQL))
            print("Applied stratum_app grants.")
        with engine.connect() as conn:
            problems = check_rls_readiness(conn)
    finally:
        engine.dispose()

    if problems:
        print("NOT READY for the stratum_app cutover:")
        for problem in problems:
            print(f"  - {problem}")
        return 1
    print("Ready: stratum_app and the RLS prerequisites are in place.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
