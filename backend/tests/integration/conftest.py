# =============================================================================
# Stratum AI - Integration Test Configuration
# =============================================================================
"""
Pytest configuration and fixtures for integration tests.

Provides:
- Database fixtures with async support
- Test tenant and user factories
- API client fixtures

NOTE: These tests require a running PostgreSQL database.
Set TEST_DATABASE_URL environment variable or use default test database.

NOTE: Run this suite on a single session-scoped event loop (the FastAPI test
app uses Starlette BaseHTTPMiddleware, which breaks across pytest-asyncio's
default per-test loops). CI passes these flags; locally run with:

    pytest tests/integration -m integration \\
        -o asyncio_default_test_loop_scope=session \\
        -o asyncio_default_fixture_loop_scope=session
"""

import asyncio
import os
from datetime import date, datetime, timezone
from typing import AsyncGenerator, Generator

import pytest
import pytest_asyncio

# RLS phase 3 (audit/RLS-ACTIVATION-PLAN.md): set STRATUM_TEST_RLS=1 to run
# every API request as a non-superuser role with row-level security enforced.
RLS_ENFORCED = os.environ.get("STRATUM_TEST_RLS") == "1"
RLS_APP_ROLE = "stratum_app_test"
from httpx import ASGITransport, AsyncClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session, sessionmaker

# Set database URLs for tests
os.environ["DATABASE_URL"] = os.environ.get(
    "TEST_DATABASE_URL",
    "postgresql+asyncpg://stratum:password@localhost:5432/stratum_ai_test",
)
os.environ["DATABASE_URL_SYNC"] = os.environ.get(
    "TEST_DATABASE_URL_SYNC",
    "postgresql://stratum:password@localhost:5432/stratum_ai_test",
)


# =============================================================================
# Async Event Loop Configuration
# =============================================================================


# NOTE: We intentionally do NOT define a custom ``event_loop`` fixture. Under
# pytest-asyncio 1.x that fixture is deprecated and ignored for tests (which run
# on a per-test function loop), while async *fixtures* would still bind to it —
# the split produced "Future attached to a different loop" / "Event loop is
# closed" errors through Starlette's BaseHTTPMiddleware. Letting pytest-asyncio
# own a single consistent loop per test keeps engine, app, and client aligned.


# =============================================================================
# Database Fixtures
# =============================================================================


@pytest.fixture(scope="session")
def sync_engine():
    """Create a sync database engine for setup/teardown."""
    from app.core.config import settings

    engine = create_engine(
        settings.database_url_sync,
        echo=False,
        pool_pre_ping=True,
    )
    yield engine
    engine.dispose()


@pytest_asyncio.fixture(scope="function")
async def async_engine():
    """
    Create an async database engine per test.

    Function-scoped to avoid "Future attached to a different loop" errors
    that occur when a session-scoped engine creates connections on one
    event loop but tests run on another (pytest-asyncio creates a new
    loop per function with asyncio_mode=auto).
    """
    from app.core.config import settings

    engine = create_async_engine(
        settings.database_url,
        echo=False,
        pool_pre_ping=True,
        pool_size=5,
        max_overflow=0,
    )
    yield engine
    await engine.dispose()


@pytest_asyncio.fixture(scope="function")
async def db_session(async_engine) -> AsyncGenerator[AsyncSession, None]:
    """
    Create a database session for each test with savepoint-based rollback.

    Strategy:
    1. Open a real connection + begin an outer transaction.
    2. Start a savepoint (begin_nested) inside that transaction.
    3. Hand the session to both test fixtures and endpoint code.
    4. After each endpoint commit(), the savepoint listener restarts it.
    5. On teardown, roll back the outer transaction → all changes vanish.
    """
    connection = await async_engine.connect()
    transaction = await connection.begin()

    session = AsyncSession(bind=connection, expire_on_commit=False, autoflush=False)

    # Use nested transactions (savepoints) so endpoint commit() doesn't
    # close our outer transaction.
    nested = await connection.begin_nested()

    # After every commit from endpoint code, restart the savepoint
    @event.listens_for(session.sync_session, "after_transaction_end")
    def restart_savepoint(session_inner, trans):
        if trans.nested and not trans._parent.nested:
            session_inner.begin_nested()

    yield session

    # Tear down: rollback everything
    await session.close()
    await transaction.rollback()
    await connection.close()


@pytest.fixture(autouse=True)
def _reset_db_tenant_context():
    """Each test starts and ends with no RLS tenant or superadmin context.

    Task bodies called directly (``.run()``) skip Celery's postrun hook, so a
    tenant they set would otherwise leak into later tests in this process.
    """
    from app.db import tenant_context as tc

    tenant_token = tc.set_current_tenant(None)
    flag_token = tc._superadmin_verified.set(False)
    yield
    tc._superadmin_verified.reset(flag_token)
    tc.reset_current_tenant(tenant_token)


@pytest.fixture(autouse=True)
def _reset_security_redis_pool():
    """Reset app.core.security's cached Redis pool between tests.

    The module caches its Redis pool on the first event loop that touches it
    (fine in prod — one long-lived loop per worker). Tests may run on fresh
    loops, so a pool cached by an earlier test (e.g. via a login call) would
    raise 'Event loop is closed' in later ones. Drop the cache after each test.
    """
    yield
    import app.core.security as security

    security._redis_pool = None
    security._redis_pool_lock = None


@pytest.fixture(scope="function")
def sync_db_session(sync_engine) -> Generator[Session, None, None]:
    """Create a sync database session for tests that require it."""
    SessionLocal = sessionmaker(bind=sync_engine, autoflush=False)
    session = SessionLocal()

    try:
        yield session
        session.rollback()
    finally:
        session.close()


# =============================================================================
# Application and Client Fixtures
# =============================================================================


@pytest_asyncio.fixture(scope="function")
async def app():
    """
    Build a stripped-down FastAPI app for integration tests.

    The full ``create_application()`` adds middleware (rate-limiter, audit,
    prometheus) that creates async Redis / DB connections at middleware init
    time.  Those connections bind to the *import-time* event loop, which
    differs from the per-test loop created by pytest-asyncio, causing
    "Future attached to a different loop" RuntimeErrors.

    To avoid this, we construct a **lightweight test app** that keeps the
    router & tenant middleware but drops the problematic I/O middleware.
    """
    from fastapi import FastAPI
    from fastapi.responses import ORJSONResponse

    from app.api.v1 import api_router
    from app.core.config import settings
    from app.middleware.tenant import TenantMiddleware

    application = FastAPI(
        title="Stratum AI (test)",
        default_response_class=ORJSONResponse,
    )

    # Only the tenant middleware – enough for auth / row-level security
    application.add_middleware(TenantMiddleware)

    # Include the full API router (same routes as production)
    application.include_router(api_router, prefix=settings.api_v1_prefix)

    # Minimal health endpoint (some tests may hit /health)
    @application.get("/health")
    async def health():
        return {"status": "healthy"}

    yield application


@pytest_asyncio.fixture(scope="function")
async def client(app, db_session) -> AsyncGenerator[AsyncClient, None]:
    """
    Create an async HTTP client for API testing.

    Overrides the database session dependency.
    """
    from app.db.session import get_async_session

    # Override the database dependency. With STRATUM_TEST_RLS=1 each request
    # runs as the non-superuser runtime role, so row-level security is
    # enforced exactly as it will be in production after the role cutover.
    # Fixtures still seed data as the superuser.
    async def get_test_session():
        if not RLS_ENFORCED:
            yield db_session
            return
        from app.db.tenant_context import apply_to_session

        await db_session.execute(text(f"SET LOCAL ROLE {RLS_APP_ROLE}"))
        await apply_to_session(db_session)
        try:
            yield db_session
        finally:
            try:
                await db_session.execute(text("RESET ROLE"))
            except Exception:  # noqa: BLE001 - aborted txn; teardown rolls back
                pass

    app.dependency_overrides[get_async_session] = get_test_session

    # app.tenancy.deps.get_db is a *separate* wrapper around get_async_session,
    # so overriding get_async_session alone doesn't reach endpoints that depend
    # on get_db (e.g. pacing). Override it too so those endpoints share the test
    # savepoint session and can see fixture-created rows.
    try:
        from app.tenancy.deps import get_db as tenancy_get_db

        app.dependency_overrides[tenancy_get_db] = get_test_session
    except ImportError:  # pragma: no cover - defensive
        pass

    async with AsyncClient(
        transport=ASGITransport(app=app),
        base_url="http://testserver",
    ) as ac:
        yield ac

    # Clear dependency overrides
    app.dependency_overrides.clear()


@pytest_asyncio.fixture(scope="function")
async def authenticated_client(client, test_user, test_tenant) -> AsyncClient:
    """
    Create an authenticated client with JWT token.
    """
    from app.core.security import create_access_token

    token = create_access_token(
        subject=test_user["id"],
        additional_claims={
            "email": test_user["email"],
            "tenant_id": test_tenant["id"],
            "role": test_user["role"],
        },
    )

    client.headers["Authorization"] = f"Bearer {token}"
    client.headers["X-Tenant-ID"] = str(test_tenant["id"])

    return client


# =============================================================================
# Test Data Factories
# =============================================================================


@pytest_asyncio.fixture(scope="function")
async def test_tenant(db_session) -> dict:
    """Create a test tenant."""
    from app.base_models import Tenant

    tenant = Tenant(
        name="Test Tenant",
        slug="test-tenant",
        plan="professional",
        max_users=10,
        max_campaigns=100,
    )

    db_session.add(tenant)
    await db_session.flush()

    return {
        "id": tenant.id,
        "name": tenant.name,
        "slug": tenant.slug,
        "plan": tenant.plan,
    }


@pytest_asyncio.fixture(scope="function")
async def test_user(db_session, test_tenant) -> dict:
    """Create a test user."""
    from app.base_models import User, UserRole
    from app.core.security import get_password_hash

    user = User(
        tenant_id=test_tenant["id"],
        email="test@example.com",
        email_hash="test@example.com",  # Simplified for tests
        password_hash=get_password_hash("testpassword123"),
        full_name="Test User",
        role=UserRole.ADMIN,
        is_active=True,
        is_verified=True,
    )

    db_session.add(user)
    await db_session.flush()

    return {
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "role": user.role.value,
        "tenant_id": test_tenant["id"],
    }


@pytest_asyncio.fixture(scope="function")
async def test_campaign(db_session, test_tenant) -> dict:
    """Create a test campaign."""
    from app.models.campaign_builder import CampaignDraft

    campaign = CampaignDraft(
        tenant_id=test_tenant["id"],
        name="Test Campaign",
        status="draft",
        platform="meta",
        draft_json={
            "objective": "conversions",
            "daily_budget": 100.0,
            "currency": "USD",
        },
    )

    db_session.add(campaign)
    await db_session.flush()

    return {
        "id": str(campaign.id),
        "name": campaign.name,
        "status": campaign.status,
        "platform": campaign.platform,
        "daily_budget": campaign.draft_json.get("daily_budget"),
    }


@pytest_asyncio.fixture(scope="function")
async def test_signal_health(db_session, test_tenant) -> dict:
    """Create a test signal health record."""
    from app.models.trust_layer import FactSignalHealthDaily, SignalHealthStatus

    record = FactSignalHealthDaily(
        tenant_id=test_tenant["id"],
        date=date.today(),
        platform="meta",
        emq_score=85.0,
        event_loss_pct=3.5,
        freshness_minutes=30,
        api_error_rate=0.5,
        status=SignalHealthStatus.OK,
    )

    db_session.add(record)
    await db_session.flush()

    return {
        "id": str(record.id),
        "tenant_id": test_tenant["id"],
        "platform": record.platform,
        "emq_score": record.emq_score,
        "status": record.status.value,
    }


@pytest_asyncio.fixture(scope="function")
async def test_action(db_session, test_tenant, test_user) -> dict:
    """Create a test action queue item."""
    import json

    from app.models.trust_layer import FactActionsQueue

    action = FactActionsQueue(
        tenant_id=test_tenant["id"],
        date=date.today(),
        action_type="budget_increase",
        entity_type="campaign",
        entity_id="campaign_123",
        entity_name="Test Campaign",
        platform="meta",
        action_json=json.dumps({"amount": 50, "percentage": 10}),
        status="queued",
        created_by_user_id=test_user["id"],
    )

    db_session.add(action)
    await db_session.flush()

    return {
        "id": str(action.id),
        "tenant_id": test_tenant["id"],
        "action_type": action.action_type,
        "status": action.status,
        "entity_name": action.entity_name,
    }


# =============================================================================
# Utility Fixtures
# =============================================================================


@pytest.fixture
def auth_headers(test_user, test_tenant):
    """Generate authentication headers for API requests."""
    from app.core.security import create_access_token

    token = create_access_token(
        subject=test_user["id"],
        additional_claims={
            "email": test_user["email"],
            "tenant_id": test_tenant["id"],
            "role": test_user["role"],
        },
    )

    return {
        "Authorization": f"Bearer {token}",
        "X-Tenant-ID": str(test_tenant["id"]),
    }


@pytest_asyncio.fixture(scope="function")
async def superadmin_user(db_session) -> dict:
    """Create the superadmin user backing ``superadmin_headers``.

    Superadmin endpoints resolve the caller via ``get_current_user``
    (``SELECT User WHERE id = <jwt subject>``) and audit tables FK
    ``user_id -> users.id``. The token must therefore be signed for a real
    superadmin row, otherwise requests 401 and event inserts violate the FK.
    """
    from app.base_models import Tenant, User, UserRole
    from app.core.security import get_password_hash

    tenant = Tenant(
        name="Superadmin Tenant",
        slug="superadmin-tenant",
        plan="enterprise",
        max_users=100,
        max_campaigns=1000,
    )
    db_session.add(tenant)
    await db_session.flush()

    user = User(
        tenant_id=tenant.id,
        email="admin@stratum.ai",
        email_hash="admin@stratum.ai",
        password_hash=get_password_hash("adminpassword123"),
        full_name="Super Admin",
        role=UserRole.SUPERADMIN,
        is_active=True,
        is_verified=True,
    )
    db_session.add(user)
    await db_session.flush()

    return {
        "id": user.id,
        "email": user.email,
        "role": user.role.value,
        "tenant_id": tenant.id,
    }


@pytest_asyncio.fixture(scope="function")
async def superadmin_headers(superadmin_user) -> dict:
    """Generate superadmin authentication headers for a real superadmin row."""
    from app.core.security import create_access_token

    token = create_access_token(
        subject=superadmin_user["id"],
        additional_claims={
            "email": superadmin_user["email"],
            "role": superadmin_user["role"],
        },
    )

    return {
        "Authorization": f"Bearer {token}",
    }


# =============================================================================
# Database Setup/Teardown
# =============================================================================


@pytest.fixture(scope="session", autouse=True)
def setup_test_database(sync_engine):
    """Build the test schema with the real Alembic migration chain (#343).

    Previously this fixture built schema via ``Base.metadata.create_all``
    plus manual ``CREATE TYPE`` / ``ALTER COLUMN`` DDL to fake the native
    enums migrations create — which let model<->migration drift pass
    unnoticed (see migration 055). Running the actual chain keeps the test
    schema identical to production (native enum columns included, so
    ``StrEnumType.bind_expression``'s CAST just works) at a cost of ~10s
    once per session.

    Requires a pgvector-enabled PostgreSQL image (migration 049 runs
    ``CREATE EXTENSION vector``) — CI uses ``pgvector/pgvector:pg16``,
    same as the local compose db.
    """
    from pathlib import Path

    from alembic import command
    from alembic.config import Config
    from sqlalchemy import text

    with sync_engine.begin() as conn:
        # Clean slate: nukes tables, enum types, and the vector extension
        # in one shot (migration 049 recreates the extension).
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))
        # Revision ids reach 38 chars; Alembic's default version table is
        # VARCHAR(32). Pre-create it wide (same as fix_alembic_version.py —
        # the version_num_width kwarg in env.py is not a real Alembic
        # option and is silently ignored).
        conn.execute(
            text(
                "CREATE TABLE alembic_version ("
                "version_num VARCHAR(128) NOT NULL, "
                "CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num))"
            )
        )

    backend_dir = Path(__file__).resolve().parents[2]
    cfg = Config(str(backend_dir / "alembic.ini"))
    cfg.set_main_option("script_location", str(backend_dir / "migrations"))
    # migrations/env.py reads settings.database_url_sync, which the
    # os.environ lines at the top of this module already point at
    # TEST_DATABASE_URL_SYNC before any app import.
    command.upgrade(cfg, "head")

    # RLS phase 3: a runtime role with no superuser and no BYPASSRLS, so the
    # row-level security policies are enforced on requests made as it.
    # Roles are cluster-wide; grants are re-applied because the schema was
    # just rebuilt.
    with sync_engine.begin() as conn:
        conn.execute(text(f"""
                DO $$
                BEGIN
                    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '{RLS_APP_ROLE}') THEN
                        CREATE ROLE {RLS_APP_ROLE} NOLOGIN NOSUPERUSER NOBYPASSRLS;
                    END IF;
                END $$;
                GRANT USAGE ON SCHEMA public TO {RLS_APP_ROLE};
                GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
                    TO {RLS_APP_ROLE};
                GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public
                    TO {RLS_APP_ROLE};
                GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO {RLS_APP_ROLE};
                """))

    if RLS_ENFORCED:
        # The app's own engines (used by webhooks, Celery tasks and anything
        # that opens AsyncSessionLocal/SyncSessionLocal itself) connect as the
        # runtime role too, so code paths outside the request session are held
        # to row-level security as well. Test fixtures use their own engines
        # and still seed as the superuser.
        from app.db.session import async_engine as app_async_engine
        from app.db.session import sync_engine as app_sync_engine

        def _as_app_role(dbapi_connection, connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute(f"SET ROLE {RLS_APP_ROLE}")
            cursor.close()

        event.listen(app_async_engine.sync_engine, "connect", _as_app_role)
        event.listen(app_sync_engine, "connect", _as_app_role)

    yield


# =============================================================================
# Sample Data Fixtures
# =============================================================================


@pytest.fixture
def sample_platform_metrics():
    """Sample platform metrics for EMQ calculation."""
    from app.analytics.logic.emq_calculation import PlatformMetrics

    return PlatformMetrics(
        platform="meta",
        pixel_events=10000,
        capi_events=8500,
        matched_events=8000,
        pages_with_pixel=95,
        total_pages=100,
        events_configured=8,
        events_expected=10,
        avg_conversion_latency_hours=2.5,
        platform_conversions=500,
        ga4_conversions=520,
        platform_revenue=50000.0,
        ga4_revenue=52000.0,
        last_event_at=datetime.now(timezone.utc),
    )
