# =============================================================================
# Stratum AI - FastAPI Main Application
# =============================================================================
"""
Main FastAPI application entry point.
Configures routers, middleware, and application lifecycle events.
"""

import asyncio
import logging
import os
import secrets
import time
from contextlib import asynccontextmanager
from typing import AsyncGenerator, Optional

import sentry_sdk
import structlog
from fastapi import (
    FastAPI,
    HTTPException,
    Query,
    Request,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sse_starlette.sse import EventSourceResponse
from starlette.responses import Response

from app.api.realtime import realtime_router
from app.api.v1 import api_router
from app.auth.ws import (
    WS_CLOSE_TRY_AGAIN,
    WSAuthError,
    authorize_ws_token,
    close_when_unauthorized,
    next_recheck,
)
from app.core.config import settings
from app.core.exceptions import StratumError
from app.core.logging import get_logger, setup_logging
from app.core.websocket import ws_manager
from app.db.session import async_engine, check_database_health
from app.middleware.audit import AuditMiddleware
from app.middleware.csrf import CSRFMiddleware
from app.middleware.rate_limit import RateLimitMiddleware
from app.middleware.security import SecurityHeadersMiddleware
from app.middleware.tenant import TenantMiddleware, bearer_token

# HTTP request metrics come from the prometheus-fastapi-instrumentator wired
# in create_application() (stratum_http_* series, templated-path labels).
# Domain metrics (EMQ, trust gate, autopilot, CAPI, Celery, ...) live in
# app.core.metrics. Do not add hand-rolled per-request collectors here: raw
# request.url.path labels create unbounded series cardinality.


def metrics_access_allowed(
    authorization_header: str,
    api_key: str,
    *,
    require_key: bool = False,
) -> bool:
    """Gate for /metrics.

    When ``api_key`` is set, require a constant-time-compared
    ``Authorization: Bearer <key>`` header. When ``api_key`` is empty:
    allow (local/dev scrape) unless ``require_key`` is True, in which
    case deny — production must never expose tenant-labeled series.
    """
    if not api_key:
        return not require_key
    return secrets.compare_digest(authorization_header, f"Bearer {api_key}")


def docs_access_allowed(provided_key: str, configured_key: str) -> bool:
    """Gate for /docs, /redoc, /openapi.json in production.

    Empty ``configured_key`` disables documentation (deny all). A
    configured key must match ``provided_key`` in constant time.
    """
    if not configured_key:
        return False
    return secrets.compare_digest(provided_key, configured_key)


WS_BEARER_PREFIX = "bearer."


def extract_ws_access_token(
    subprotocols: list[str] | tuple[str, ...] | None,
) -> Optional[str]:
    """Read the access token from WebSocket subprotocols, never the query string.

    Clients offer a single subprotocol ``bearer.<jwt>``. Query-string tokens
    leak via access logs, Referer headers, and browser history.
    """
    if not subprotocols:
        return None
    for proto in subprotocols:
        if isinstance(proto, str) and proto.startswith(WS_BEARER_PREFIX):
            token = proto[len(WS_BEARER_PREFIX) :]
            if token:
                return token
    return None


async def check_readiness() -> dict:
    """Readiness signal for the Railway healthcheck (INF-002).

    Ready only when BOTH hard dependencies respond: Postgres (queries) and
    Redis (Celery broker + cache + rate limiting). A third-party outage
    (e.g. SendGrid) must NOT fail readiness, so it is deliberately excluded —
    the readiness probe gates traffic routing, and email is not on the request
    hot path.
    """
    import redis.asyncio as redis

    db_health = await check_database_health()
    db_ok = db_health.get("status") == "healthy"

    redis_ok = False
    redis_detail = "unhealthy"
    try:
        client = redis.from_url(settings.redis_url)
        await client.ping()
        await client.close()
        redis_ok = True
        redis_detail = "healthy"
    except (ConnectionError, TimeoutError, OSError) as exc:
        redis_detail = f"unhealthy: {exc}"

    return {
        "ready": db_ok and redis_ok,
        "database": db_health.get("status", "unknown"),
        "redis": redis_detail,
    }


# Setup logging
setup_logging()
logger = get_logger(__name__)


# =============================================================================
# Application Lifecycle
# =============================================================================
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator:
    """
    Application lifecycle manager.
    Handles startup and shutdown events.
    """
    # Startup
    logger.info(
        "application_starting",
        app_name=settings.app_name,
        environment=settings.app_env,
        debug=settings.debug,
    )

    # Initialize Sentry (production and staging)
    if settings.sentry_dsn and settings.app_env in ("production", "staging"):
        from sentry_sdk.integrations.celery import CeleryIntegration
        from sentry_sdk.integrations.fastapi import FastApiIntegration
        from sentry_sdk.integrations.logging import LoggingIntegration
        from sentry_sdk.integrations.redis import RedisIntegration
        from sentry_sdk.integrations.sqlalchemy import SqlalchemyIntegration

        def _before_send(event: dict, hint: dict) -> dict | None:
            """Strip PII from Sentry events before transmission."""
            if "request" in event and "data" in event["request"]:
                data = event["request"]["data"]
                if isinstance(data, dict):
                    for key in list(data.keys()):
                        if any(
                            s in key.lower()
                            for s in (
                                "password",
                                "token",
                                "secret",
                                "ssn",
                                "credit_card",
                            )
                        ):
                            data[key] = "[REDACTED]"
            return event

        sentry_sdk.init(
            dsn=settings.sentry_dsn,
            environment=settings.app_env,
            release=settings.sentry_release,
            traces_sample_rate=settings.sentry_traces_sample_rate,
            profiles_sample_rate=settings.sentry_profiles_sample_rate,
            send_default_pii=False,
            before_send=_before_send,  # type: ignore[arg-type]
            integrations=[
                FastApiIntegration(transaction_style="endpoint"),
                SqlalchemyIntegration(),
                CeleryIntegration(monitor_beat_tasks=True),
                RedisIntegration(),
                LoggingIntegration(level=None, event_level=logging.ERROR),
            ],
        )
        logger.info(
            "sentry_initialized",
            environment=settings.app_env,
            release=settings.sentry_release,
        )

    # Verify database connection (with timeout to prevent blocking startup)
    try:
        db_health = await asyncio.wait_for(check_database_health(), timeout=10.0)
        if db_health["status"] != "healthy":
            logger.error("database_connection_failed", **db_health)
        else:
            logger.info("database_connected")
    except asyncio.TimeoutError:
        logger.error(
            "database_health_check_timeout",
            detail="Database health check timed out after 10s",
        )

    # Redis must not evict keys silently (revocations, webhook replay markers,
    # Celery and audit queues). Managed Redis is configured outside the repo,
    # so check the live policy; this only logs and never blocks startup.
    try:
        from redis.exceptions import RedisError

        from app.core.redis_policy import check_redis_eviction_policy
        from app.core.security import get_redis_pool

        await asyncio.wait_for(
            check_redis_eviction_policy(await get_redis_pool()), timeout=5.0
        )
    except (asyncio.TimeoutError, ConnectionError, OSError, RedisError) as e:
        logger.warning(
            "redis_eviction_policy_check_failed", error_type=type(e).__name__
        )

    # Start WebSocket manager (graceful degradation if Redis unavailable)
    try:
        await ws_manager.start()
        logger.info("websocket_manager_started")
    except (ConnectionError, TimeoutError, OSError) as e:
        logger.warning(
            "websocket_manager_start_failed",
            error=str(e),
            detail="App will run without real-time WebSocket support",
        )

    # Auto-train ML models if none exist (e.g., fresh Railway deploy)
    try:
        from pathlib import Path

        models_path = Path(settings.ml_models_path)
        if settings.ml_auto_train and (
            not models_path.exists() or not list(models_path.glob("*.pkl"))
        ):
            logger.info(
                "ml_models_not_found",
                path=str(models_path),
                detail="Training from sample data",
            )
            from app.ml.data_loader import TrainingDataLoader
            from app.ml.train import ModelTrainer

            df = TrainingDataLoader.generate_sample_data(
                num_campaigns=100, days_per_campaign=30
            )
            trainer = ModelTrainer(str(models_path))
            trainer.train_all(df, include_platform_models=False)
            logger.info(
                "ml_models_auto_trained",
                models=list(str(p.name) for p in models_path.glob("*.pkl")),
            )
    except (OSError, ValueError, ImportError, RuntimeError) as e:
        logger.warning(
            "ml_auto_train_failed",
            error=str(e),
            detail="ML predictions will be unavailable",
        )

    # Register platform ad-adapters so the stratum action layer can resolve
    # them by platform (Meta/Google/TikTok/Snapchat). Previously defined but
    # never called at startup, leaving the registry empty.
    try:
        from app.stratum.adapters.registry import register_default_adapters

        register_default_adapters()
        logger.info("platform_adapters_registered")
    except (ImportError, RuntimeError, ValueError) as e:
        logger.warning("platform_adapter_registration_failed", error=str(e))

    # Bootstrap the superadmin account when it does not exist yet. This is
    # create-only: an existing account keeps its password and active/verified
    # flags, so a password changed through the UI survives a restart. Use
    # SUPERADMIN_FORCE_RESET=true for the credential-recovery path. A missing
    # or invalid SUPERADMIN_* config is non-fatal here and only skips the seed.
    try:
        from scripts.seed_superadmin import create_superadmin

        await create_superadmin()
        logger.info("superadmin_seed_completed")
    except Exception as e:
        logger.warning("superadmin_seed_failed", error=str(e))

    # Load per-tenant PII encryption keys into the in-memory cache, provisioning
    # any tenant that lacks one (AUTH-05). Non-fatal: on failure, encrypt/decrypt
    # fall back to the legacy global-derived key (dual-read).
    try:
        from app.core.pii_keys import initialize_pii_keys
        from app.db.session import async_session_factory

        async with async_session_factory() as db:
            result = await initialize_pii_keys(db)
        logger.info("pii_keys_ready", **result)
    except Exception as e:
        logger.warning("pii_keys_init_failed", error=str(e))

    yield

    # Shutdown
    logger.info("application_shutting_down")

    # Stop WebSocket manager
    await ws_manager.stop()
    logger.info("websocket_manager_stopped")

    await async_engine.dispose()
    logger.info("database_connections_closed")


# =============================================================================
# Application Factory
# =============================================================================
def create_application() -> FastAPI:
    """
    Create and configure the FastAPI application.
    """
    app = FastAPI(
        title=settings.app_name,
        description="Enterprise Marketing Intelligence Platform - Unified analytics across Meta, Google, TikTok & Snapchat",
        version="1.0.0",
        docs_url="/docs",
        redoc_url="/redoc",
        openapi_url="/openapi.json",
        default_response_class=JSONResponse,
        lifespan=lifespan,
    )

    # -------------------------------------------------------------------------
    # Prometheus HTTP Instrumentation (#508)
    # -------------------------------------------------------------------------
    # Importing app.core.metrics registers the domain metrics (EMQ, trust
    # gate, autopilot, signal health, CAPI, ...) in the global registry so
    # the always-on /metrics endpoint below serves them. instrument()
    # attaches the HTTP latency/size/in-progress collectors plus the
    # per-tenant request counter; it is a no-op unless ENABLE_METRICS=true
    # (should_respect_env_var). Deliberately NOT setup_metrics(): its
    # expose() would register a second, env-gated /metrics route alongside
    # the unconditional one below.
    from app.core.metrics import (
        create_instrumentator,
        refresh_worker_up_metric,
        request_by_tenant_instrumentation,
    )

    create_instrumentator().add(request_by_tenant_instrumentation()).instrument(app)

    # -------------------------------------------------------------------------
    # Documentation Access Control (Production)
    # -------------------------------------------------------------------------
    # OpenAPI docs are enabled in all environments but protected in production
    # with a simple API key gate to prevent unauthorized scanning.
    if settings.is_production:
        # NOTE: do not re-import HTTPException/status here. A local import binds
        # the name as a function-local for all of create_application(), so when
        # this production-only block is skipped (test/dev/load-test), every
        # route/middleware closure that references HTTPException hits
        # "NameError: free variable not associated with a value" and 500s
        # (notably /health). Use the module-level imports instead.
        DOCS_API_KEY = (settings.docs_api_key or "").strip()

        async def verify_docs_access(request: Request) -> None:
            """Require DOCS_API_KEY for docs access in production.

            Unset key disables documentation entirely (503). An incorrect
            or missing ``api_key`` query parameter returns 403.
            """
            # Allow internal health checks without key
            if request.url.path in (
                "/health",
                "/health/ready",
                "/health/live",
                "/metrics",
            ):
                return
            provided = request.query_params.get("api_key", "")
            if docs_access_allowed(provided, DOCS_API_KEY):
                return
            if not DOCS_API_KEY:
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Documentation disabled in production",
                )
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Documentation access requires a valid api_key query parameter",
            )

        # Mount docs behind the access gate
        from fastapi.openapi.docs import get_redoc_html, get_swagger_ui_html

        @app.get("/docs", include_in_schema=False)
        async def custom_docs(request: Request):
            await verify_docs_access(request)
            return get_swagger_ui_html(
                openapi_url="/openapi.json",
                title=f"{settings.app_name} - Swagger UI",
                swagger_js_url="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js",
                swagger_css_url="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css",
            )

        @app.get("/redoc", include_in_schema=False)
        async def custom_redoc(request: Request):
            await verify_docs_access(request)
            return get_redoc_html(
                openapi_url="/openapi.json",
                title=f"{settings.app_name} - ReDoc",
                redoc_js_url="https://cdn.jsdelivr.net/npm/redoc@2/bundles/redoc.standalone.js",
            )

        @app.get("/openapi.json", include_in_schema=False)
        async def custom_openapi(request: Request):
            await verify_docs_access(request)
            return JSONResponse(content=app.openapi())

    # -------------------------------------------------------------------------
    # Middleware Stack
    # -------------------------------------------------------------------------
    # Starlette's add_middleware uses insert(0, ...) so the LAST call
    # becomes the OUTERMOST middleware.  Order below is innermost → outermost.
    # Execution: CORS → timing → Security → Audit → Tenant → RateLimit
    #            → Gzip → ExceptionMiddleware → Router
    # (HTTP Prometheus metrics are handled by the instrumentator above,
    #  not a hand-rolled middleware.)
    # -------------------------------------------------------------------------

    # Log allowed CORS origins at startup for easier debugging
    logger.info(
        "cors_origins_configured",
        origins=settings.cors_origins_list,
        frontend_url=settings.frontend_url,
    )

    # Gzip compression
    app.add_middleware(GZipMiddleware, minimum_size=1000)

    # Rate limiting
    app.add_middleware(
        RateLimitMiddleware,
        requests_per_minute=settings.rate_limit_per_minute,
        burst_size=settings.rate_limit_burst,
    )

    # CSRF protection for state-changing requests
    app.add_middleware(CSRFMiddleware)

    # Tenant extraction and validation
    app.add_middleware(TenantMiddleware)

    # Audit logging for state-changing requests
    app.add_middleware(AuditMiddleware)

    # Security headers (CSP, HSTS, X-Frame-Options, etc.)
    app.add_middleware(SecurityHeadersMiddleware)

    # Request timing middleware
    @app.middleware("http")
    async def add_timing_header(request: Request, call_next):
        """Add request timing and request ID headers."""
        import uuid

        request_id = request.headers.get("X-Request-ID", str(uuid.uuid4()))
        structlog.contextvars.bind_contextvars(request_id=request_id)

        start_time = time.perf_counter()
        response = await call_next(request)
        process_time = (time.perf_counter() - start_time) * 1000

        response.headers["X-Request-ID"] = request_id
        response.headers["X-Process-Time-Ms"] = f"{process_time:.2f}"

        # Log request completion
        logger.info(
            "request_completed",
            method=request.method,
            path=request.url.path,
            status_code=response.status_code,
            duration_ms=round(process_time, 2),
        )

        return response

    # CORS — MUST be last add_middleware call so it is the outermost
    # middleware.  This ensures Access-Control-Allow-Origin is set on
    # ALL responses, including early 401s from TenantMiddleware.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=settings.cors_allow_credentials,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=[
            "Authorization",
            "Content-Type",
            "X-Request-ID",
            "X-Tenant-ID",
            "Accept",
            "Origin",
        ],
        expose_headers=["X-Request-ID", "X-Rate-Limit-Remaining"],
    )

    # -------------------------------------------------------------------------
    # Exception Handlers
    # -------------------------------------------------------------------------
    @app.exception_handler(StratumError)
    async def stratum_error_handler(request: Request, exc: StratumError):
        """Handle all Stratum domain exceptions with structured response."""
        logger.warning(
            "domain_error",
            error_code=exc.error_code,
            detail=exc.detail,
            path=request.url.path,
            method=request.method,
            context=exc.context,
        )
        return JSONResponse(
            status_code=exc.status_code,
            content={
                "success": False,
                "error": {
                    "code": exc.error_code,
                    "message": exc.detail,
                    "context": exc.context if settings.debug else {},
                },
            },
        )

    @app.exception_handler(Exception)
    async def global_exception_handler(request: Request, exc: Exception):
        """Global exception handler for unhandled errors."""
        logger.error(
            "unhandled_exception",
            error=str(exc),
            error_type=type(exc).__name__,
            path=request.url.path,
            method=request.method,
        )

        if settings.is_development:
            import traceback

            return JSONResponse(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                content={
                    "success": False,
                    "error": str(exc),
                    "error_type": type(exc).__name__,
                    "traceback": traceback.format_exc(),
                },
            )

        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "success": False,
                "error": "An unexpected error occurred",
                "message": "Please contact support if this persists",
            },
        )

    # -------------------------------------------------------------------------
    # Include Routers
    # -------------------------------------------------------------------------
    app.include_router(api_router, prefix=settings.api_v1_prefix)

    # -------------------------------------------------------------------------
    # Static Files - Frontend SPA + uploaded assets
    # -------------------------------------------------------------------------
    from pathlib import Path as _Path

    from starlette.staticfiles import StaticFiles

    # Uploads — only the "local" storage backend serves files from disk here.
    # With the "s3" backend, assets live in the bucket and file_url points at
    # S3/R2 directly, so no static mount is needed (INF-001).
    if (settings.asset_storage_backend or "local").lower() != "s3":
        uploads_dir = _Path(settings.asset_upload_dir)
        uploads_dir.mkdir(parents=True, exist_ok=True)
        app.mount(
            "/uploads/assets",
            StaticFiles(directory=str(uploads_dir)),
            name="uploaded-assets",
        )

    # Frontend SPA — serve built React app from /app/frontend/dist when present.
    # On Railway, frontend ships as a separate nginx service so this directory
    # legitimately won't exist on the backend container; that's not an error.
    frontend_dist = _Path(__file__).resolve().parent.parent.parent / "frontend" / "dist"
    if frontend_dist.exists():
        app.mount(
            "/assets",
            StaticFiles(directory=str(frontend_dist / "assets")),
            name="frontend-assets",
        )
        app.mount(
            "/images",
            StaticFiles(directory=str(frontend_dist / "images")),
            name="frontend-images",
        )
        app.mount(
            "/icons",
            StaticFiles(directory=str(frontend_dist / "icons")),
            name="frontend-icons",
        )

        @app.get("/{full_path:path}", response_class=HTMLResponse)
        async def serve_spa(full_path: str, request: Request):
            """Serve index.html for all non-API routes (React Router support)."""
            # Don't intercept API or docs routes
            if full_path.startswith(
                ("api", "docs", "openapi.json", "uploads", "health")
            ):
                raise HTTPException(status_code=404, detail="Not Found")
            index_html = frontend_dist / "index.html"
            if index_html.exists():
                return HTMLResponse(content=index_html.read_text(encoding="utf-8"))
            raise HTTPException(status_code=404, detail="Frontend not built")

    else:
        logger.info(
            "frontend_dist_not_present",
            path=str(frontend_dist),
            detail="backend-only deployment; frontend served by separate service",
        )

    # -------------------------------------------------------------------------
    # Health Check Endpoints
    # -------------------------------------------------------------------------
    @app.get("/health", tags=["Health"])
    async def health_check():
        """
        Health check endpoint for load balancers and orchestrators.
        Returns service status and hard-dependency health (DB + Redis).

        Does NOT make a live third-party API call (e.g. SendGrid): a health
        probe must not depend on an external provider's availability. Email
        provider configuration is reported as configured/not_configured only.
        """
        readiness = await check_readiness()
        # Worker liveness is informational — it does NOT gate readiness (the API
        # serves fine without the worker), but surfaces a dead worker/beat that
        # Railway can't HTTP-probe directly (INF-003).
        try:
            from app.workers.tasks.monitoring import worker_is_alive

            worker_status = "alive" if worker_is_alive() else "down"
        except (ImportError, RuntimeError, OSError):
            worker_status = "unknown"
        return {
            "status": "healthy" if readiness["ready"] else "unhealthy",
            "version": "1.0.0",
            "environment": settings.app_env,
            "database": readiness["database"],
            "redis": readiness["redis"],
            "worker": worker_status,
            # Mirrors EmailService._send_email's precedence: SendGrid first,
            # SMTP as the fallback, nothing otherwise. Reporting on
            # sendgrid_api_key alone called a fully working SMTP setup
            # "not_configured" — the check knew about one of the two providers
            # the service actually supports, so configuring Resend over SMTP
            # looked like it had failed. Names the provider rather than saying
            # "configured", because which one is sending matters when mail
            # stops arriving.
            "email_provider": (
                "sendgrid"
                if settings.sendgrid_api_key
                else (
                    "smtp"
                    if settings.smtp_user and settings.smtp_password
                    else "not_configured"
                )
            ),
        }

    @app.get("/health/ready", tags=["Health"])
    async def readiness_check():
        """Readiness probe — 200 when ready, 503 until DB AND Redis are up.

        This is the endpoint Railway's healthcheck targets (INF-002).
        """
        readiness = await check_readiness()
        if not readiness["ready"]:
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={
                    "status": "not_ready",
                    "database": readiness["database"],
                    "redis": readiness["redis"],
                },
            )
        return {"status": "ready"}

    @app.get("/health/live", tags=["Health"])
    async def liveness_check():
        """Liveness probe - returns 200 if the service is alive."""
        return {"status": "alive"}

    # -------------------------------------------------------------------------
    # Public Demo Metrics (No Auth Required)
    # -------------------------------------------------------------------------
    @app.get("/public/demo-metrics", tags=["Public"])
    async def public_demo_metrics():
        """
        Public endpoint returning aggregate platform health metrics for the landing page.
        No authentication required. Data is anonymized and cached for 60 seconds.
        """
        import json
        from datetime import datetime, timezone

        import redis.asyncio as redis

        cache_key = "public:demo-metrics"
        try:
            redis_client = redis.from_url(settings.redis_url)
            cached = await redis_client.get(cache_key)
            if cached:
                await redis_client.close()
                return json.loads(cached)
        except (ConnectionError, TimeoutError, OSError):
            pass  # Fallback to computing on cache miss or Redis unavailable

        # Aggregate metrics from database (anonymized)
        try:
            from sqlalchemy import func, select

            from app.db.session import async_session_maker
            from app.models import Campaign, CampaignMetric, TrustGateEvaluation

            async with async_session_maker() as db:
                # Trust score: average of recent evaluations
                trust_query = select(
                    func.avg(TrustGateEvaluation.composite_score)
                ).where(
                    TrustGateEvaluation.created_at
                    >= datetime.now(timezone.utc).replace(
                        hour=0, minute=0, second=0, microsecond=0
                    )
                )
                trust_result = await db.execute(trust_query)
                trust_score = round(trust_result.scalar() or 97.4, 1)

                # Total spend today
                spend_query = select(func.sum(CampaignMetric.spend_cents)).where(
                    CampaignMetric.date == datetime.now(timezone.utc).date()
                )
                spend_result = await db.execute(spend_query)
                total_spend = round((spend_result.scalar() or 0) / 100, 2)

                # Active campaigns count
                campaigns_query = select(func.count(Campaign.id)).where(
                    Campaign.is_deleted == False,
                    Campaign.status.in_(["ACTIVE", "RUNNING"]),
                )
                campaigns_result = await db.execute(campaigns_query)
                active_campaigns = campaigns_result.scalar() or 0

                # Conversions today
                conv_query = select(func.sum(CampaignMetric.conversions)).where(
                    CampaignMetric.date == datetime.now(timezone.utc).date()
                )
                conv_result = await db.execute(conv_query)
                conversions = conv_result.scalar() or 0
        except Exception:
            # Fallback to computed estimates when DB unavailable
            trust_score = 97.4
            total_spend = 0.0
            active_campaigns = 0
            conversions = 0

        data = {
            "trust_score": trust_score,
            "total_spend_usd": total_spend,
            "active_campaigns": active_campaigns,
            "conversions_today": conversions,
            "platforms_connected": ["meta", "google", "tiktok", "snapchat"],
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }

        # Cache for 60 seconds
        try:
            redis_client = redis.from_url(settings.redis_url)
            await redis_client.setex(cache_key, 60, json.dumps(data))
            await redis_client.close()
        except (ConnectionError, TimeoutError, OSError):
            pass

        return data

    # -------------------------------------------------------------------------
    # Public Health Stream (Server-Sent Events for Landing Page)
    # -------------------------------------------------------------------------
    @app.get("/public/events/stream", tags=["Public"])
    async def public_event_stream(request: Request):
        """
        Public Server-Sent Events endpoint for the landing page demo widget.
        Returns anonymized aggregate metrics every 30 seconds.
        No authentication required.
        """
        import asyncio
        import json
        from datetime import datetime, timezone

        async def event_generator():
            while True:
                if await request.is_disconnected():
                    break
                # Return cached demo metrics
                metrics = await public_demo_metrics()
                yield {
                    "event": "metrics",
                    "data": json.dumps(metrics),
                }
                # Send heartbeat
                yield {"event": "heartbeat", "data": "ping"}
                await asyncio.sleep(30)

        return EventSourceResponse(event_generator())

    # -------------------------------------------------------------------------
    # Prometheus Metrics Endpoint
    # -------------------------------------------------------------------------
    # Always-on exposition of the full global registry (domain metrics +
    # HTTP collectors when ENABLE_METRICS=true — see instrumentation above).
    # The registry carries tenant_id-labeled series (EMQ, autopilot, trust
    # gate), so exposition is gated. Production/staging refuse to start
    # without METRICS_API_KEY (Settings.enforce_production_safety). Unset
    # remains open only in development so local scrapes still work.
    METRICS_API_KEY = (settings.metrics_api_key or "").strip()

    @app.get("/metrics", include_in_schema=False)
    async def metrics(request: Request):
        """Prometheus metrics endpoint."""
        auth_header = request.headers.get("authorization", "")
        if not metrics_access_allowed(
            auth_header,
            METRICS_API_KEY,
            require_key=settings.app_env in ("production", "staging"),
        ):
            return JSONResponse(
                status_code=status.HTTP_403_FORBIDDEN,
                content={"detail": "Metrics access requires a valid bearer token"},
            )
        # Worker liveness is pull-based: nothing scrapes the worker, so the API
        # reads its Redis heartbeat and publishes the result at scrape time.
        # Refreshing here rather than on a timer means the exported value is
        # never staler than the scrape itself.
        refresh_worker_up_metric()
        return Response(
            content=generate_latest(),
            media_type=CONTENT_TYPE_LATEST,
        )

    # -------------------------------------------------------------------------
    # Server-Sent Events for Real-Time Updates
    # -------------------------------------------------------------------------
    @app.get("/api/v1/events/stream", tags=["Real-Time"])
    async def event_stream(request: Request):
        """
        Server-Sent Events endpoint for real-time dashboard updates.
        Clients connect here to receive live notifications.

        NOTE: Auth is handled via the Authorization header (processed by
        TenantMiddleware). Do NOT add a query-string token parameter —
        tokens in URLs leak via server logs, Referer headers, and
        browser history.
        """
        import redis.asyncio as redis

        # SECURITY: TenantMiddleware checks revocation once, when the request
        # arrives, and never loads the user. A stream outlives that, so check
        # the account here and keep re-checking below.
        token = bearer_token(request) or ""
        requested_tenant = getattr(request.state, "tenant_id", None)
        try:
            identity = await authorize_ws_token(token, requested_tenant)
        except WSAuthError as exc:
            raise HTTPException(
                status_code=(
                    status.HTTP_503_SERVICE_UNAVAILABLE
                    if exc.code == WS_CLOSE_TRY_AGAIN
                    else status.HTTP_401_UNAUTHORIZED
                ),
                detail=exc.reason,
            ) from exc

        async def event_generator():
            redis_client = redis.from_url(settings.redis_url)
            pubsub = redis_client.pubsub()

            tenant_id = identity.tenant_id
            channel = f"events:tenant:{tenant_id}" if tenant_id else "events:global"

            await pubsub.subscribe(channel)
            logger.info("sse_client_connected", channel=channel)

            try:
                while True:
                    if await request.is_disconnected():
                        break

                    message = await pubsub.get_message(
                        ignore_subscribe_messages=True, timeout=1.0
                    )

                    if message and message["type"] == "message":
                        yield {
                            "event": "update",
                            "data": message["data"].decode("utf-8"),
                        }

                    # Heartbeat at least every 30 seconds, then wait for the
                    # next check. Nothing is sent once access has ended.
                    yield {"event": "heartbeat", "data": "ping"}
                    ended = await next_recheck(
                        token, requested_tenant, identity.expires_at
                    )
                    if ended is not None:
                        logger.info("sse_authorization_ended", reason=ended.reason)
                        break
            finally:
                await pubsub.unsubscribe(channel)
                await redis_client.close()
                logger.info("sse_client_disconnected", channel=channel)

        return EventSourceResponse(event_generator())

    # -------------------------------------------------------------------------
    # WebSocket Endpoint for Real-Time Updates
    # -------------------------------------------------------------------------
    @app.websocket("/ws")
    async def websocket_endpoint(
        websocket: WebSocket,
        tenant_id: Optional[int] = Query(default=None),
    ):
        """
        WebSocket endpoint for real-time dashboard updates.

        Auth: offer subprotocol ``bearer.<access_jwt>``. Query-string tokens
        are rejected (they leak via logs, Referer, and browser history).

        Query params:
        - tenant_id: Superadmin-only target tenant (ignored for other roles)

        Message types:
        - emq_update: EMQ score changes
        - incident_opened/closed: Incident notifications
        - autopilot_mode_change: Autopilot mode updates
        - action_status_update: Action queue status changes
        - action_recommendation: New action recommendations
        - platform_status: Platform health updates
        """
        # SECURITY: Require a valid access token via Sec-WebSocket-Protocol.
        # Anonymous connections could receive tenant-scoped data without auth.
        offered = list(websocket.scope.get("subprotocols") or [])
        token = extract_ws_access_token(offered)
        if not token:
            await websocket.close(code=4001, reason="Authentication required")
            return
        # SECURITY: revocation, account status, role and tenant (TEN-001) are
        # all checked here, because TenantMiddleware only runs for HTTP.
        try:
            identity = await authorize_ws_token(token, tenant_id)
        except WSAuthError as exc:
            await websocket.close(code=exc.code, reason=exc.reason)
            return

        # Connect the client (echo the bearer subprotocol so the handshake
        # completes — browsers require the server to pick one offered value).
        client_id = await ws_manager.connect(
            websocket=websocket,
            tenant_id=identity.tenant_id,
            user_id=identity.user_id,
            subprotocol=f"{WS_BEARER_PREFIX}{token}",
        )

        logger.info(
            "websocket_connection_established",
            client_id=client_id,
            tenant_id=identity.tenant_id,
        )

        # A socket outlives the check above, so keep re-checking it.
        recheck = asyncio.create_task(
            close_when_unauthorized(
                ws_manager, client_id, token, tenant_id, identity.expires_at
            )
        )

        try:
            while True:
                # Receive and handle messages from client
                data = await websocket.receive_text()
                await ws_manager.handle_client_message(client_id, data)

        except WebSocketDisconnect:
            await ws_manager.disconnect(client_id)
            logger.info(
                "websocket_connection_closed",
                client_id=client_id,
                reason="client_disconnect",
            )

        except (ConnectionError, OSError, RuntimeError) as e:
            await ws_manager.disconnect(client_id)
            logger.error(
                "websocket_connection_error",
                client_id=client_id,
                error=str(e),
            )

        finally:
            recheck.cancel()

    # /ws/stats lives in app.api.realtime so it carries the superadmin guard
    # and can be exercised by the integration test app (B-060).
    app.include_router(realtime_router)

    return app


# Create the application instance
app = create_application()


# =============================================================================
# Development Server Entry Point
# =============================================================================
if __name__ == "__main__":
    import uvicorn

    uvicorn.run(
        "app.main:app",
        host="0.0.0.0",  # nosec B104
        port=8000,
        reload=settings.is_development,
        log_level="info",
    )
