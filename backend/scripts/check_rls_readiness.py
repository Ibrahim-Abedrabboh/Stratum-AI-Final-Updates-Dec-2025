"""Check a database is ready for the app to run as stratum_app (RLS phase 4).

Usage (from backend/, with MIGRATION_DATABASE_URL or DATABASE_URL_SYNC
pointing at the target database as its owner):

    python scripts/check_rls_readiness.py

Exits 0 when ready, 1 with one line per problem otherwise. Read-only.
"""

import sys

from sqlalchemy import create_engine


def main() -> int:
    """Run the readiness check against the configured database."""
    from app.core.config import settings
    from app.db.rls_readiness import check_rls_readiness

    engine = create_engine(settings.alembic_database_url)
    try:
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
