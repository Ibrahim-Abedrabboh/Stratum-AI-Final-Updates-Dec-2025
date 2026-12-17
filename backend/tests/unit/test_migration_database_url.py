"""RLS phase 4: migrations can run as the owner while the app runs restricted."""

from app.core.config import Settings


def _settings(**overrides):
    base = dict(
        database_url="postgresql+asyncpg://app:pw@db:5432/stratum",
        database_url_sync="postgresql://app:pw@db:5432/stratum",
    )
    base.update(overrides)
    return Settings(**base)


def test_migrations_default_to_the_app_sync_url():
    s = _settings()
    assert s.alembic_database_url == "postgresql://app:pw@db:5432/stratum"


def test_migration_url_overrides_for_the_owner_role():
    s = _settings(migration_database_url="postgresql://owner:pw@db:5432/stratum")
    assert s.alembic_database_url == "postgresql://owner:pw@db:5432/stratum"


def test_env_py_uses_the_alembic_url():
    from pathlib import Path

    env_py = Path(__file__).resolve().parents[2] / "migrations" / "env.py"
    assert "settings.alembic_database_url" in env_py.read_text()
