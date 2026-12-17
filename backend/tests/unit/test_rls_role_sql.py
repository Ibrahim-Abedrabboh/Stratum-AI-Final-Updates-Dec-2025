"""Migration 072 must run exactly the SQL that the re-grant command runs."""

import importlib.util
from pathlib import Path

from app.db import rls_role


def _migration():
    path = (
        Path(__file__).resolve().parents[2]
        / "migrations/versions/20261217_040000_072_rls_runtime_role.py"
    )
    spec = importlib.util.spec_from_file_location("m072", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_grant_sql_matches():
    assert _migration().GRANT_SQL == rls_role.GRANT_SQL


def test_revoke_sql_matches():
    assert _migration().REVOKE_SQL == rls_role.REVOKE_SQL


def test_downgrade_never_drops_the_role():
    assert "DROP ROLE" not in rls_role.REVOKE_SQL
