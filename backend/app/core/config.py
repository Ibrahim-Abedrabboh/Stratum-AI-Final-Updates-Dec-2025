# =============================================================================
# Stratum AI - Application Configuration
# =============================================================================
"""
Centralized configuration management using Pydantic Settings.
All environment variables are validated and typed.
"""

import os
import re
import secrets
import warnings
from difflib import get_close_matches
from functools import lru_cache
from typing import List, Literal, Optional

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# Generate cryptographically secure defaults so the application never
# silently runs with a well-known, guessable key.  These are regenerated
# every process start, which forces operators to set stable values via
# environment variables for any non-ephemeral deployment.
_DEV_SECRET_KEY = f"dev-autogen-{secrets.token_urlsafe(32)}"
_DEV_JWT_SECRET = f"jwt-autogen-{secrets.token_urlsafe(32)}"
_DEV_PII_KEY = secrets.token_urlsafe(32)  # 43-char URL-safe string

# Substrings that only appear in template/example secret values (B-007).
_TEMPLATE_SECRET_MARKERS = (
    "your-",
    "your_",
    "change-in-production",
    "changeme",
    "change_me",
    "change-me",
    "replace-me",
    "replace_me",
    "placeholder",
)


class Settings(BaseSettings):
    """Application settings with validation and type hints."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # -------------------------------------------------------------------------
    # Application Settings
    # -------------------------------------------------------------------------
    app_name: str = Field(default="Stratum AI", description="Application name")
    app_env: Literal["development", "staging", "production", "test"] = Field(
        default="development"
    )
    debug: bool = Field(default=False)
    secret_key: str = Field(
        default_factory=lambda: _DEV_SECRET_KEY,
        description="Secret key for signing",
    )
    api_v1_prefix: str = Field(default="/api/v1")

    # -------------------------------------------------------------------------
    # Database Configuration
    # -------------------------------------------------------------------------
    database_url: str = Field(
        default="postgresql+asyncpg://stratum:password@localhost:5432/stratum_ai"
    )
    database_url_sync: str = Field(
        default="postgresql://stratum:password@localhost:5432/stratum_ai"
    )
    # RLS phase 4: Alembic connects as the schema owner while the app may run
    # as the restricted stratum_app role. Unset, migrations use the app's sync
    # URL exactly as before.
    migration_database_url: Optional[str] = Field(default=None)
    # Pool sizing (DB-001). Each process (API worker, Celery worker, beat) opens
    # up to pool_size + max_overflow connections. On Railway, budget the total
    # across ALL processes against the Postgres plan's connection limit and set
    # these via env per service (DB_POOL_SIZE / DB_MAX_OVERFLOW).
    db_pool_size: int = Field(default=10)
    db_max_overflow: int = Field(default=20)
    db_pool_recycle: int = Field(default=3600)
    # Seconds to wait for a free connection before raising instead of blocking
    # forever. Without this, pool exhaustion hangs the request/task indefinitely.
    db_pool_timeout: int = Field(default=30)

    @property
    def alembic_database_url(self) -> str:
        """URL Alembic uses: the owner URL when set, else the app's sync URL."""
        return self.migration_database_url or self.database_url_sync

    @field_validator("database_url", mode="before")
    @classmethod
    def ensure_async_driver(cls, v: str) -> str:
        """Convert Railway/Heroku postgresql:// to postgresql+asyncpg:// for async engine."""
        if isinstance(v, str):
            if v.startswith("postgres://"):
                return v.replace("postgres://", "postgresql+asyncpg://", 1)
            if v.startswith("postgresql://") and "+asyncpg" not in v:
                return v.replace("postgresql://", "postgresql+asyncpg://", 1)
        return v

    @field_validator("database_url_sync", mode="before")
    @classmethod
    def ensure_sync_driver(cls, v: str) -> str:
        """Ensure sync URL uses standard postgresql:// driver."""
        if isinstance(v, str):
            if v.startswith("postgres://"):
                return v.replace("postgres://", "postgresql://", 1)
            if v.startswith("postgresql+asyncpg://"):
                return v.replace("postgresql+asyncpg://", "postgresql://", 1)
        return v

    # -------------------------------------------------------------------------
    # Redis Configuration
    # -------------------------------------------------------------------------
    redis_url: str = Field(default="redis://localhost:6379/0")
    celery_broker_url: str = Field(default="redis://localhost:6379/1")
    celery_result_backend: str = Field(default="redis://localhost:6379/2")

    # -------------------------------------------------------------------------
    # ML Provider Configuration
    # -------------------------------------------------------------------------
    ml_provider: Literal["local", "vertex"] = Field(
        default="local",
        description="ML inference provider: 'local' for scikit-learn or 'vertex' for Google Vertex AI",
    )
    ml_models_path: str = Field(default="./ml_models")
    ml_auto_train: bool = Field(
        default=True,
        description="Train ML models from sample data at startup when none are "
        "found. Defaults on (a fresh Railway deploy self-heals). Set false in "
        "CI/health-check environments where blocking startup on training would "
        "exhaust memory and fail the health probe.",
    )
    google_cloud_project: Optional[str] = Field(default=None)
    vertex_ai_endpoint: Optional[str] = Field(default=None)
    google_application_credentials: Optional[str] = Field(default=None)

    # -------------------------------------------------------------------------
    # Ad Platform Configuration
    # -------------------------------------------------------------------------
    use_mock_ad_data: bool = Field(
        default=False,
        description="Use mock data instead of real ad platform APIs (dev only)",
    )

    # Meta/Facebook
    meta_app_id: Optional[str] = Field(default=None)
    meta_app_secret: Optional[str] = Field(default=None)
    meta_access_token: Optional[str] = Field(default=None)
    meta_api_version: str = Field(default="v25.0")
    meta_ad_account_ids: Optional[str] = Field(default=None)

    # Google Ads
    google_ads_developer_token: Optional[str] = Field(default=None)
    google_ads_client_id: Optional[str] = Field(default=None)
    google_ads_client_secret: Optional[str] = Field(default=None)
    google_ads_refresh_token: Optional[str] = Field(default=None)
    google_ads_customer_id: Optional[str] = Field(default=None)

    # Google Analytics 4 (read-only sign-in, separate from Google Ads)
    ga4_client_id: Optional[str] = Field(default=None)
    ga4_client_secret: Optional[str] = Field(default=None)

    # TikTok
    tiktok_app_id: Optional[str] = Field(default=None)
    tiktok_secret: Optional[str] = Field(default=None)
    tiktok_access_token: Optional[str] = Field(default=None)
    tiktok_advertiser_id: Optional[str] = Field(default=None)

    # Snapchat
    snapchat_client_id: Optional[str] = Field(default=None)
    snapchat_client_secret: Optional[str] = Field(default=None)
    snapchat_access_token: Optional[str] = Field(default=None)
    snapchat_ad_account_id: Optional[str] = Field(default=None)

    # -------------------------------------------------------------------------
    # WhatsApp Business API Configuration
    # -------------------------------------------------------------------------
    whatsapp_phone_number_id: Optional[str] = Field(
        default=None, description="WhatsApp Business Phone Number ID"
    )
    whatsapp_access_token: Optional[str] = Field(
        default=None, description="WhatsApp Business API access token"
    )
    whatsapp_business_account_id: Optional[str] = Field(
        default=None, description="WhatsApp Business Account ID"
    )
    whatsapp_verify_token: str = Field(
        default="",
        description="Token for webhook verification — must be set via WHATSAPP_VERIFY_TOKEN env var",
    )
    whatsapp_app_secret: Optional[str] = Field(
        default=None,
        description="WhatsApp/Meta App Secret for webhook signature verification",
    )
    whatsapp_api_version: str = Field(
        default="v18.0", description="WhatsApp/Meta Graph API version"
    )

    # -------------------------------------------------------------------------
    # HubSpot CRM Configuration
    # -------------------------------------------------------------------------
    hubspot_client_id: Optional[str] = Field(
        default=None, description="HubSpot OAuth App Client ID"
    )
    hubspot_client_secret: Optional[str] = Field(
        default=None, description="HubSpot OAuth App Client Secret"
    )
    hubspot_api_key: Optional[str] = Field(
        default=None, description="HubSpot API Key (legacy, prefer OAuth)"
    )

    # -------------------------------------------------------------------------
    # Pipedrive CRM Configuration
    # -------------------------------------------------------------------------
    pipedrive_client_id: Optional[str] = Field(
        default=None, description="Pipedrive OAuth App Client ID"
    )
    pipedrive_client_secret: Optional[str] = Field(
        default=None, description="Pipedrive OAuth App Client Secret"
    )

    # -------------------------------------------------------------------------
    # Market Intelligence Configuration
    # -------------------------------------------------------------------------
    market_intel_provider: Literal["mock", "serpapi", "dataforseo"] = Field(
        default="mock"
    )
    serpapi_key: Optional[str] = Field(default=None)
    dataforseo_login: Optional[str] = Field(default=None)
    dataforseo_password: Optional[str] = Field(default=None)

    # -------------------------------------------------------------------------
    # Security Configuration
    # -------------------------------------------------------------------------
    jwt_secret_key: str = Field(
        default_factory=lambda: _DEV_JWT_SECRET, description="JWT signing key"
    )
    jwt_algorithm: str = Field(default="HS256")
    access_token_expire_minutes: int = Field(default=30)
    refresh_token_expire_days: int = Field(default=7)
    pii_encryption_key: str = Field(
        default_factory=lambda: _DEV_PII_KEY, description="AES encryption key for PII"
    )

    # -------------------------------------------------------------------------
    # CORS Configuration
    # -------------------------------------------------------------------------
    cors_origins: str = Field(default="http://localhost:3000,http://localhost:5173")
    cors_allow_credentials: bool = Field(default=True)

    @property
    def cors_origins_list(self) -> List[str]:
        """Get CORS origins as a list, always including frontend_url."""
        origins = [
            origin.strip().rstrip("/")
            for origin in self.cors_origins.split(",")
            if origin.strip()
        ]
        # Always include frontend_url so cross-origin requests from the
        # frontend are never blocked due to a missing CORS_ORIGINS entry.
        frontend = self.frontend_url.strip().rstrip("/")
        if frontend and frontend not in origins:
            origins.append(frontend)
        return origins

    # -------------------------------------------------------------------------
    # CDN cache purge (CMS publishing)
    # -------------------------------------------------------------------------
    # Unset provider = no purge. Used by app.workers.tasks.cms when a post is
    # published so cached blog pages refresh.
    cdn_provider: Optional[Literal["cloudflare", "cloudfront", "fastly"]] = Field(
        default=None, description="CDN to purge on CMS publish"
    )
    cdn_api_key: Optional[str] = Field(
        default=None, description="CDN API token (Cloudflare, Fastly)"
    )
    cdn_zone_id: Optional[str] = Field(
        default=None, description="Cloudflare zone ID or CloudFront distribution ID"
    )
    cdn_base_url: Optional[str] = Field(
        default=None, description="Public site base URL used to build purge URLs"
    )

    # -------------------------------------------------------------------------
    # Observability
    # -------------------------------------------------------------------------
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = Field(
        default="INFO"
    )
    log_format: Literal["json", "console"] = Field(default="json")
    sentry_dsn: Optional[str] = Field(default=None)
    sentry_traces_sample_rate: float = Field(
        default=0.1, description="Sentry performance traces sample rate (0.0-1.0)"
    )
    sentry_profiles_sample_rate: float = Field(
        default=0.1, description="Sentry profiling sample rate (0.0-1.0)"
    )
    sentry_release: Optional[str] = Field(
        default=None, description="Sentry release tag (e.g. git SHA or version)"
    )
    # P0 on-call alerting (MON-002). An incoming-webhook URL (Slack / PagerDuty
    # Events v2 / Opsgenie / generic) that the monitoring task POSTs critical
    # pipeline-health failures to. The escalation code already exists; this
    # declares the setting so it is actually wired (was read via getattr and
    # therefore always None/off).
    alert_webhook_url: Optional[str] = Field(
        default=None,
        description="Incoming webhook for critical (P0) operational alerts",
    )

    # -------------------------------------------------------------------------
    # SMTP / Email Configuration
    # -------------------------------------------------------------------------
    smtp_host: Optional[str] = Field(default=None, description="SMTP server hostname")
    smtp_port: int = Field(default=587, description="SMTP server port")
    smtp_user: Optional[str] = Field(default=None, description="SMTP username")
    smtp_password: Optional[str] = Field(default=None, description="SMTP password")
    smtp_tls: bool = Field(default=True, description="Use STARTTLS")
    smtp_ssl: bool = Field(default=False, description="Use SSL")
    sendgrid_api_key: Optional[str] = Field(
        default=None, description="SendGrid API key (preferred over SMTP)"
    )
    sendgrid_webhook_token: Optional[str] = Field(
        default=None,
        description="Secret token for verifying SendGrid inbound webhooks",
    )
    email_from_name: str = Field(
        default="Stratum AI", description="Sender display name"
    )
    email_from_address: str = Field(
        default="noreply@stratumai.app", description="Sender email address"
    )
    frontend_url: str = Field(
        default="http://localhost:5173", description="Frontend base URL for email links"
    )
    oauth_redirect_base_url: str = Field(
        default="http://localhost:8000",
        description="Base URL for OAuth redirect callbacks",
    )
    email_verification_expire_hours: int = Field(
        default=24, description="Email verification token TTL in hours"
    )
    password_reset_expire_hours: int = Field(
        default=1, description="Password reset token TTL in hours"
    )

    # -------------------------------------------------------------------------
    # LLM (Copilot) Configuration
    # -------------------------------------------------------------------------
    # When `copilot_llm_enabled` is False (default) the Copilot uses the
    # keyword-classifier templates in `services/agents/copilot_agent.py`
    # — fast, deterministic, free. When True, the same classifier still
    # runs (to produce intent + suggestions + data cards) but the
    # response *message text* is generated by Anthropic Claude using the
    # tenant's live metrics as context. On any LLM error (missing key,
    # network, rate limit) we silently fall back to the template path.
    copilot_llm_enabled: bool = Field(
        default=False,
        description="Route Copilot responses through Anthropic Claude when True",
    )
    anthropic_api_key: Optional[str] = Field(
        default=None,
        description="Anthropic API key — required when copilot_llm_enabled=True",
    )
    copilot_llm_model: str = Field(
        default="claude-haiku-4-5-20251001",
        description="Anthropic model id for Copilot completions",
    )
    copilot_llm_max_tokens: int = Field(
        default=600,
        description="Max output tokens per Copilot LLM call",
    )
    copilot_llm_timeout_seconds: float = Field(
        default=8.0,
        description="Hard timeout per Copilot LLM call before falling back to templates",
    )

    # -------------------------------------------------------------------------
    # Copilot RAG (PR1: indexing only — bridge wiring lands in PR2)
    # -------------------------------------------------------------------------
    copilot_rag_enabled: bool = Field(
        default=False,
        description="Retrieve relevant Stratum docs and inject into the Copilot prompt",
    )
    openai_api_key: Optional[str] = Field(
        default=None,
        description="OpenAI key — required when copilot_rag_enabled=True (text-embedding-3-small)",
    )
    copilot_rag_embedding_model: str = Field(
        default="text-embedding-3-small",
        description="OpenAI embedding model. 1536-dim, must match the migration's vector(1536) column",
    )
    copilot_rag_top_k: int = Field(
        default=4,
        description="How many doc chunks to retrieve per query before sending to Claude",
    )
    copilot_rag_chunk_chars: int = Field(
        default=1200,
        description="Target characters per chunk during indexing (paragraph-boundary aware)",
    )

    # -------------------------------------------------------------------------
    # Stripe Payments Configuration
    # -------------------------------------------------------------------------
    stripe_secret_key: Optional[str] = Field(
        default=None, description="Stripe secret API key"
    )
    stripe_publishable_key: Optional[str] = Field(
        default=None, description="Stripe publishable key"
    )
    stripe_webhook_secret: Optional[str] = Field(
        default=None, description="Stripe webhook signing secret"
    )
    stripe_starter_price_id: Optional[str] = Field(
        default=None, description="Stripe Price ID for Starter tier"
    )
    stripe_professional_price_id: Optional[str] = Field(
        default=None, description="Stripe Price ID for Professional tier"
    )
    stripe_enterprise_price_id: Optional[str] = Field(
        default=None, description="Stripe Price ID for Enterprise tier"
    )

    # -------------------------------------------------------------------------
    # Paddle Payments Configuration
    # -------------------------------------------------------------------------
    # Which gateway /payments routes dispatch to. Stripe remains the default so
    # that adding Paddle credentials alone never silently reroutes billing; the
    # switch is an explicit, revertible config change.
    payment_gateway: Literal["stripe", "paddle"] = Field(
        default="stripe", description="Active payment gateway for /payments routes"
    )
    paddle_environment: Literal["production", "sandbox"] = Field(
        default="production", description="Paddle API environment"
    )
    paddle_api_key: Optional[str] = Field(
        default=None,
        description="Paddle server-side API key (pdl_live_... / pdl_sdbx_...)",
    )
    paddle_client_token: Optional[str] = Field(
        default=None,
        description="Paddle client-side token (live_... / test_...); safe to expose to the browser",
    )
    paddle_webhook_secret: Optional[str] = Field(
        default=None,
        description="Paddle notification destination endpoint_secret_key, for webhook HMAC verification",
    )
    # Paddle attaches trials to the *price*, not the transaction, so each paid
    # tier needs two prices: one with a trial and one without. Which is used is
    # decided per tenant by _trial_days_for_tenant().
    paddle_starter_price_id: Optional[str] = Field(
        default=None, description="Paddle Price ID for Starter tier (no trial)"
    )
    paddle_starter_trial_price_id: Optional[str] = Field(
        default=None, description="Paddle Price ID for Starter tier (14-day trial)"
    )
    paddle_professional_price_id: Optional[str] = Field(
        default=None, description="Paddle Price ID for Professional tier (no trial)"
    )
    paddle_professional_trial_price_id: Optional[str] = Field(
        default=None, description="Paddle Price ID for Professional tier (14-day trial)"
    )
    paddle_enterprise_price_id: Optional[str] = Field(
        default=None,
        description="Paddle Price ID for Enterprise tier; unset because Enterprise is contact-sales",
    )
    # Defence in depth on top of the HMAC signature check, which is the real
    # gate. Defaults to OFF because production sits behind Cloudflare and an
    # nginx edge: if the resolved peer is a Cloudflare address rather than
    # Paddle's, enforcing would reject every genuine webhook and silently stop
    # billing. The handler logs each mismatch either way, so turn this on only
    # once "paddle_webhook_ip_not_allowlisted" has stopped appearing.
    # The page that HOSTS the Paddle checkout overlay — not a post-payment
    # redirect. Paddle appends "?_ptxn=<transaction_id>" to it and Paddle.js on
    # that page opens the checkout. Unlike Stripe there is no Paddle-hosted
    # page to redirect to, so this must be a route we serve that loads
    # Paddle.js. Defaults to "{frontend_url}/checkout".
    paddle_checkout_url: Optional[str] = Field(
        default=None,
        description="URL of the page hosting the Paddle.js checkout overlay",
    )
    paddle_webhook_enforce_ip_allowlist: bool = Field(
        default=False,
        description="Reject Paddle webhooks from IPs outside Paddle's published ranges",
    )
    # Paddle's documented maximum variance, and its own SDK default, is 5s.
    # Exposed as config because it is the one setting that can reject 100% of
    # webhooks: if this host's clock drifts past the window, every signature
    # fails and billing silently stops. Widen it to recover while NTP is fixed.
    # The handler logs the observed age on each rejection, so the right value
    # is visible rather than guessed.
    paddle_webhook_signature_tolerance_seconds: int = Field(
        default=5,
        ge=1,
        le=3600,
        description="Max accepted age of a Paddle webhook signature timestamp",
    )

    # -------------------------------------------------------------------------
    # Asset / object storage (INF-001)
    # -------------------------------------------------------------------------
    # Where uploaded creative assets are persisted. "local" writes to
    # asset_upload_dir (only durable if that path is a mounted volume);
    # "s3" streams to an S3-compatible bucket (AWS S3 or Cloudflare R2) so
    # assets survive container restarts/redeploys on Railway.
    asset_storage_backend: str = Field(
        default="local",
        description='Object storage backend for uploads: "local" or "s3"',
    )
    asset_upload_dir: str = Field(
        default="uploads/assets",
        description="Local filesystem dir for the 'local' backend (mount a volume here on Railway)",
    )
    asset_s3_bucket: Optional[str] = Field(
        default=None, description="Bucket name for the 's3' backend"
    )
    asset_s3_endpoint_url: Optional[str] = Field(
        default=None,
        description="Custom S3 endpoint (set for Cloudflare R2; leave unset for AWS S3)",
    )
    asset_s3_region: str = Field(
        default="auto", description="S3 region ('auto' for R2)"
    )
    asset_s3_access_key: Optional[str] = Field(default=None)
    asset_s3_secret_key: Optional[str] = Field(default=None)
    asset_s3_public_base_url: Optional[str] = Field(
        default=None,
        description="Public base URL for stored objects (CDN/R2 public domain). "
        "When set, a stable public URL is returned instead of a presigned one.",
    )

    # -------------------------------------------------------------------------
    # Rate Limiting
    # -------------------------------------------------------------------------
    rate_limit_per_minute: int = Field(default=100)
    rate_limit_burst: int = Field(default=20)

    # -------------------------------------------------------------------------
    # Endpoint gates (docs / metrics)
    # -------------------------------------------------------------------------
    # /metrics is tenant-exempt and exports tenant_id-labeled series. Empty is
    # allowed in development (open scrape); production/staging reject startup
    # without a key so the route cannot ship unauthenticated.
    metrics_api_key: Optional[str] = Field(
        default=None,
        description="Bearer key required to scrape /metrics",
    )
    # Empty in production disables /docs, /redoc, and /openapi.json (503).
    # Set a key to expose them behind ?api_key=.
    docs_api_key: Optional[str] = Field(
        default=None,
        description="Query-param key for /docs in production; empty disables docs",
    )

    # -------------------------------------------------------------------------
    # Feature Flags
    # -------------------------------------------------------------------------
    # Competitor Intelligence ships on. It was shelved because the refresh
    # worker fabricated benchmarks with random.randint; _apply_scan_result now
    # writes only what scan_competitor sources (site metadata, social links,
    # Meta Ad Library active-ad count and platforms) and leaves everything a
    # paid provider would be needed for as NULL.
    #
    # The API no longer serves those NULL columns at all — a null that reaches
    # a dashboard becomes a zero, and "competitor ad spend: $0" is worse than
    # not offering the number. Wire a provider and add the fields back in the
    # same change. Set FEATURE_COMPETITOR_INTEL=false to turn the surface off.
    # Newsletter unsubscribe links used to carry an unsigned
    # base64("campaign_id:subscriber_id") token, so anyone holding one could
    # walk the subscriber ids and unsubscribe the whole list. Tokens are signed
    # now, but links in already-delivered mail cannot be reissued — an inbox is
    # forever, and a broken unsubscribe link is worse than the forgery risk.
    #
    # Every legacy token accepted is logged as
    # `newsletter_legacy_unsubscribe_token_used`. Once that stops appearing,
    # set this to false and the old format is rejected.
    newsletter_accept_legacy_unsubscribe_tokens: bool = Field(default=True)
    feature_competitor_intel: bool = Field(default=True)
    feature_what_if_simulator: bool = Field(default=True)
    # Automation Rules shipped once ff6823ca reconciled the beat evaluator with
    # the flat condition_field/operator/value schema (it previously read a
    # non-existent rule.conditions and raised AttributeError on every tick).
    # Set FEATURE_AUTOMATION_RULES=false to disable.
    feature_automation_rules: bool = Field(default=True)
    feature_gdpr_compliance: bool = Field(default=True)
    # Knowledge Graph. The original blocker is GONE: Apache AGE is built into
    # the database image (backend/Dockerfile.postgres) and migration 065
    # creates the graph and its labels, so the routes no longer 500.
    #
    # Still off, for a different reason — nothing writes to the graph.
    # KnowledgeGraphSyncService has seven populate methods and a full_sync
    # orchestrator, and nothing instantiates it: no Celery task, no beat, no
    # endpoint (all 11 KG routes are GETs). Enabling this today would replace
    # a 503 with a confident empty answer — /stats reporting zero nodes and
    # /insights/problems returning [] read as "nothing is wrong", not as
    # "no data has ever been loaded".
    #
    # Flip to True once a writer exists. Nothing else is needed.
    feature_knowledge_graph: bool = Field(default=False)
    # Campaign-builder connector beat tasks (ad-account sync, token refresh,
    # health checks) hit live platform APIs — opt-in, default off (P1-2).
    enable_campaign_builder_beat: bool = Field(default=False)
    # Newsletter scheduled-send sweep dispatches campaigns whose scheduled_at
    # has arrived. Enabled: sending runs on a domain-restricted provider key.
    # Kept as an operator kill switch — set ENABLE_NEWSLETTER_BEAT=false to
    # stop scheduled sends without affecting the manual send endpoint, which
    # dispatches independently of the beat.
    enable_newsletter_beat: bool = Field(default=True)
    # Drip campaigns have no execution engine (no drip Celery task exists;
    # activate flips a flag and manual_trigger writes a "simulated" record) —
    # shelved off for launch; the whole /drip-campaigns router returns 503.
    feature_drip_campaigns: bool = Field(default=False)
    # Campaign publish marks a draft PUBLISHED with no platform call and no
    # platform_campaign_id (hardcoded SUCCESS, dispatch commented out) — a
    # data-integrity risk. Gated off until a real publish adapter lands; only
    # the publish endpoint is 503'd, draft CRUD stays available.
    enable_campaign_publish: bool = Field(default=False)

    @property
    def is_development(self) -> bool:
        """Check if running in development mode."""
        return self.app_env == "development"

    @property
    def is_production(self) -> bool:
        """Check if running in production mode."""
        return self.app_env == "production"

    @model_validator(mode="after")
    def derive_sync_url_from_async(self) -> "Settings":
        """If DATABASE_URL_SYNC was not explicitly set, derive it from DATABASE_URL."""
        default_sync = "postgresql://stratum:password@localhost:5432/stratum_ai"
        if self.database_url_sync == default_sync and self.database_url != (
            "postgresql+asyncpg://stratum:password@localhost:5432/stratum_ai"
        ):
            # DATABASE_URL was overridden (e.g. by Railway) but DATABASE_URL_SYNC was not
            sync_url = self.database_url.replace(
                "postgresql+asyncpg://", "postgresql://", 1
            )
            object.__setattr__(self, "database_url_sync", sync_url)
        return self

    @model_validator(mode="after")
    def validate_security_keys(self) -> "Settings":
        """Emit warnings for short keys, weak patterns, and insecure DB passwords."""
        # --- Short key warnings (< 32 chars) ---
        key_checks = {
            "SECRET_KEY": self.secret_key,
            "JWT_SECRET_KEY": self.jwt_secret_key,
            "PII_ENCRYPTION_KEY": self.pii_encryption_key,
        }
        for label, value in key_checks.items():
            if len(value) < 32:
                warnings.warn(
                    f"SECURITY WARNING: {label} must be set and be at least 32 "
                    f"characters long (current length: {len(value)})",
                    stacklevel=2,
                )

        # --- Weak pattern detection in secret_key ---
        weak_patterns = ["dev", "changeme", "test", "placeholder", "insecure"]
        for pattern in weak_patterns:
            if pattern in self.secret_key.lower():
                warnings.warn(
                    f"SECURITY WARNING: SECRET_KEY contains weak pattern '{pattern}'. "
                    "Use a strong random key in production.",
                    stacklevel=2,
                )
                break  # one warning is enough

        # --- Insecure database password detection ---
        insecure_passwords = ["changeme", "password", "123456", "admin", "root"]
        db_url = self.database_url or ""
        match = re.search(r"://[^:]+:([^@]+)@", db_url)
        if match:
            db_password = match.group(1)
            if db_password in insecure_passwords:
                warnings.warn(
                    f"SECURITY WARNING: database URL contains insecure password '{db_password}'. "
                    "Use a strong password in production.",
                    stacklevel=2,
                )

        return self

    @model_validator(mode="after")
    def enforce_production_safety(self) -> "Settings":
        """Reject insecure default values in production and staging environments."""
        if self.app_env in ("production", "staging"):
            if self.secret_key.startswith("dev-autogen-"):
                raise ValueError(
                    f"SECRET_KEY must be explicitly set in {self.app_env} (do not rely on auto-generated dev defaults)"
                )
            if self.jwt_secret_key.startswith("jwt-autogen-"):
                raise ValueError(
                    f"JWT_SECRET_KEY must be explicitly set in {self.app_env} (do not rely on auto-generated dev defaults)"
                )
            # PII key: reject both the old hardcoded default and auto-generated ones
            if self.pii_encryption_key == _DEV_PII_KEY:
                raise ValueError(
                    f"PII_ENCRYPTION_KEY must be explicitly set in {self.app_env} (do not rely on auto-generated dev defaults)"
                )
            # B-007: reject values copied from the env templates, and anything
            # too short to be a real key. These values are public, so starting
            # with one would let anyone forge JWTs or decrypt PII.
            for label, value in (
                ("SECRET_KEY", self.secret_key),
                ("JWT_SECRET_KEY", self.jwt_secret_key),
                ("PII_ENCRYPTION_KEY", self.pii_encryption_key),
            ):
                lowered = value.lower()
                if len(value) < 32:
                    raise ValueError(
                        f"{label} must be at least 32 characters in {self.app_env}"
                    )
                if any(marker in lowered for marker in _TEMPLATE_SECRET_MARKERS):
                    raise ValueError(
                        f"{label} looks like a placeholder from an env template; "
                        f"set a strong random value in {self.app_env}"
                    )
            if self.whatsapp_phone_number_id and not self.whatsapp_verify_token:
                import warnings

                warnings.warn(
                    f"WHATSAPP_VERIFY_TOKEN is empty in {self.app_env} "
                    "when WHATSAPP_PHONE_NUMBER_ID is configured — WhatsApp webhooks will not be verified",
                    stacklevel=2,
                )
            if (
                self.whatsapp_verify_token == "stratum-whatsapp-verify-token"
                and self.whatsapp_phone_number_id
            ):
                import warnings

                warnings.warn(
                    f"whatsapp_verify_token should be changed from default in {self.app_env} "
                    "when WhatsApp is configured — webhooks will not be secure",
                    stacklevel=2,
                )
            if self.use_mock_ad_data is True:
                raise ValueError(
                    f"use_mock_ad_data must be False in {self.app_env} — production must use real API data"
                )
            if not (self.metrics_api_key or "").strip():
                raise ValueError(
                    f"METRICS_API_KEY must be explicitly set in {self.app_env} — "
                    "/metrics is tenant-exempt and carries tenant_id-labeled series"
                )

            # CORS: reject localhost, 127.0.0.1, and wildcard origins
            for origin in self.cors_origins.split(","):
                origin = origin.strip()
                if not origin:
                    continue
                lower = origin.lower()
                if "localhost" in lower or "127.0.0.1" in lower or "*" in lower:
                    raise ValueError(
                        f"CORS_ORIGINS contains insecure origin '{origin}' in {self.app_env}. "
                        "Localhost, 127.0.0.1, and wildcard (*) origins are not allowed in production/staging."
                    )

            frontend = self.frontend_url.strip().rstrip("/")
            if frontend:
                lower = frontend.lower()
                if "localhost" in lower or "127.0.0.1" in lower:
                    raise ValueError(
                        f"FRONTEND_URL ('{frontend}') must not reference localhost or 127.0.0.1 in {self.app_env}"
                    )

        return self

    @model_validator(mode="after")
    def validate_integration_config(self) -> "Settings":
        """Catch integrations that look configured but cannot work.

        Five separate outages/dead features in this codebase shared one
        shape: a plausible-looking env var that nothing read, and no
        complaint from anything. `Settings` is declared ``extra="ignore"``,
        so a misspelled key is dropped at load and the code that reads the
        field raises AttributeError — or silently falls back — much later.

        Known instances this catches:
          * ``TIKTOK_APP_SECRET`` — the field is ``tiktok_secret``
          * ``GOOGLE_CLIENT_ID`` — the field is ``google_ads_client_id``
          * ``SLACK_WEBHOOK_URL`` — the field is ``alert_webhook_url``
          * ``COPILOT_LLM_ENABLED=true`` with no ``ANTHROPIC_API_KEY``
          * ``COPILOT_LLM_MODEL`` truncated to ``claude-haiku-4-5-20251``

        Severity is deliberately split. A half-configured integration is
        raised in production and staging, matching how this file already
        treats missing secrets. An unrecognised env var only warns — it
        cannot be proven wrong (deployments carry vars for other services)
        and a config linter must never be the reason production won't boot.
        """
        problems: list[str] = []

        # --- Half-configured integrations -----------------------------------
        # If any trigger field is set, every field in the group is required.
        groups: dict[str, tuple[list[str], list[str]]] = {
            "Meta": (["meta_app_id", "meta_app_secret"], []),
            "Google Ads": (
                [
                    "google_ads_client_id",
                    "google_ads_client_secret",
                    "google_ads_developer_token",
                ],
                [],
            ),
            "Google Analytics 4": (["ga4_client_id", "ga4_client_secret"], []),
            "TikTok": (["tiktok_app_id", "tiktok_secret"], []),
            "Snapchat": (["snapchat_client_id", "snapchat_client_secret"], []),
            "HubSpot": (["hubspot_client_id", "hubspot_client_secret"], []),
            "Pipedrive": (["pipedrive_client_id", "pipedrive_client_secret"], []),
            "Stripe": (["stripe_secret_key", "stripe_webhook_secret"], []),
            "Paddle": (["paddle_api_key", "paddle_webhook_secret"], []),
            "WhatsApp": (
                [
                    "whatsapp_access_token",
                    "whatsapp_business_account_id",
                    "whatsapp_app_secret",
                    "whatsapp_verify_token",
                ],
                ["whatsapp_phone_number_id"],
            ),
        }

        for name, (required, triggers) in groups.items():
            trigger_fields = triggers or required
            if not any(getattr(self, f, None) for f in trigger_fields):
                continue  # integration not in use at all — fine
            missing = [
                f.upper() for f in (triggers + required) if not getattr(self, f, None)
            ]
            if missing:
                problems.append(
                    f"{name} is partially configured — missing {', '.join(missing)}. "
                    f"It will fail at first use, not at startup."
                )

        # --- Feature flags switched on without their dependency --------------
        if self.copilot_llm_enabled and not self.anthropic_api_key:
            problems.append(
                "COPILOT_LLM_ENABLED is true but ANTHROPIC_API_KEY is unset — "
                "every Copilot call will fail and silently fall back to templates."
            )
        if self.copilot_rag_enabled and not self.openai_api_key:
            problems.append(
                "COPILOT_RAG_ENABLED is true but OPENAI_API_KEY is unset — "
                "retrieval will fail and citations will be empty."
            )

        # A truncated model id still starts with 'claude-', so pattern-matching
        # the prefix proves nothing. Anthropic ids end in an 8-digit date; a
        # shorter trailing digit run means the value was cut off in transit.
        if self.copilot_llm_enabled and self.copilot_llm_model:
            trailing = re.search(r"-(\d{1,7})$", self.copilot_llm_model)
            if trailing:
                problems.append(
                    f"COPILOT_LLM_MODEL='{self.copilot_llm_model}' looks truncated "
                    f"(expected an 8-digit date suffix). Anthropic will reject every "
                    f"call and the Copilot will fall back to templates."
                )

        if problems:
            detail = "\n  - ".join(problems)
            if self.app_env in ("production", "staging"):
                raise ValueError(
                    f"Integration configuration is incoherent in {self.app_env}:"
                    f"\n  - {detail}"
                )
            warnings.warn(
                f"INTEGRATION CONFIG WARNING ({self.app_env}):\n  - {detail}",
                stacklevel=2,
            )

        # --- Env vars that nothing will ever read ----------------------------
        # Scoped to prefixes this app owns. Infra vars (POSTGRES_, GRAFANA_,
        # R2_, REDIS_PASSWORD…) are consumed by docker-compose and other
        # services, so they are legitimately absent from this model.
        # `GOOGLE_` rather than `GOOGLE_ADS_` on purpose: the real bug was
        # GOOGLE_CLIENT_ID, which the narrower prefix would not have matched.
        # `SLACK_` is deliberately absent — alertmanager.yml substitutes
        # SLACK_WEBHOOK_URL itself, so it is another service's var, not ours.
        owned_prefixes = (
            "META_",
            "GOOGLE_",
            "TIKTOK_",
            "SNAPCHAT_",
            "WHATSAPP_",
            "HUBSPOT_",
            "PIPEDRIVE_",
            "STRIPE_",
            "PADDLE_",
            "ANTHROPIC_",
            "OPENAI_",
            "COPILOT_",
            "ALERT_",
        )
        known = set(type(self).model_fields)
        orphans: list[str] = []
        for key in os.environ:
            if not key.startswith(owned_prefixes) or key.lower() in known:
                continue
            suggestion = get_close_matches(key.lower(), known, n=1, cutoff=0.6)
            hint = f" — did you mean {suggestion[0].upper()}?" if suggestion else ""
            orphans.append(f"{key} is ignored{hint}")

        if orphans:
            warnings.warn(
                f"UNREAD ENV VARS ({self.app_env}) — set but bound to no setting, "
                f'because Settings is extra="ignore":\n  - '
                + "\n  - ".join(sorted(orphans)),
                stacklevel=2,
            )

        return self


@lru_cache
def get_settings() -> Settings:
    """Get cached settings instance."""
    return Settings()


# Global settings instance
settings = get_settings()
