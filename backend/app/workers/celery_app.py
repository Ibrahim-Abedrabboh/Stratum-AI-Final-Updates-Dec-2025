# =============================================================================
# Stratum AI - Celery Application Configuration
# =============================================================================
"""
Celery application setup with Redis broker and result backend.
Includes beat schedule for periodic tasks.
"""

from celery import Celery
from celery.schedules import crontab
from celery.signals import worker_process_init

from app.core.config import settings
from app.db.tenant_context import connect_celery_signals

# RLS phase 1: each task runs scoped to the tenant_id it was called with, so
# its database transactions carry that tenant (see app/db/tenant_context.py).
connect_celery_signals()

# Create Celery app
celery_app = Celery(
    "stratum_ai",
    broker=settings.celery_broker_url,
    backend=settings.celery_result_backend,
    include=[
        "app.workers.tasks",
        "app.workers.campaign_builder_tasks",
        # Autopilot execution pipeline — applies approved actions to platforms.
        # Without this the @shared_task defs are never registered, so approved
        # actions are never dispatched or executed.
        "app.tasks.apply_actions_queue",
        # Trust Engine signal-health rollup — populates FactSignalHealthDaily,
        # which feeds the trust gate, the dashboard trust layer, and the
        # execution-path signal-health check. Same registration gap as the
        # autopilot pipeline: without this the tasks were never registered.
        "app.tasks.signal_health_rollup",
        # Attribution-variance rollup — populates FactAttributionVarianceDaily.
        # Same registration gap as its sibling rollups: the task + its scheduler
        # existed but were in neither `include` nor the beat schedule, so the
        # variance table was never populated (CRM/ATTR orphaned-task fix).
        "app.tasks.attribution_variance_rollup",
        # Audience auto-sync sweep — executes PlatformAudience schedules
        # (auto_sync/next_sync_at). Without this, audiences only sync when
        # a user clicks the button and triggered_by="schedule" is dead code.
        "app.tasks.audience_auto_sync",
        # Newsletter send/schedule tasks. Without this the worker never
        # registers send_newsletter_campaign, so the send endpoint's .delay()
        # dispatched to an unregistered task and silently did nothing.
        "app.workers.newsletter_tasks",
        # Drip execution engine — the sweep, the per-enrollment advance, and the
        # stale-claim release. Registered unconditionally: the beat entry below
        # is what the feature flag gates, and `advance_drip_enrollment` must
        # stay dispatchable so an operator can drain in-flight enrollments after
        # turning the flag off.
        "app.workers.drip_tasks",
        # CRM sync and attribution writeback. Without this none of the seven
        # @shared_task defs register, so both sweeps below dispatch to nothing
        # and every scheduled CRM sync silently does not run — HubSpot's as
        # well as Pipedrive's. The manual endpoints were unaffected because
        # they call sync_all() synchronously rather than dispatching.
        "app.workers.crm_sync_tasks",
    ],
)

# Celery configuration
celery_app.conf.update(
    # Task settings
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    # Task execution settings
    task_acks_late=True,  # Acknowledge after task completes (for reliability)
    task_reject_on_worker_lost=True,
    task_track_started=True,
    # Retry settings
    task_default_retry_delay=60,  # 1 minute
    task_max_retries=3,
    # Worker settings
    worker_prefetch_multiplier=1,  # One task at a time for memory efficiency
    worker_concurrency=4,
    # Result settings
    result_expires=86400,  # Results expire after 24 hours
    # Dead letter queue — tasks that exhaust all retries are routed here
    # instead of being silently discarded.  A dedicated consumer (or manual
    # inspection via Flower / CLI) can replay or investigate failures.
    task_default_queue="default",
    task_queues={
        "default": {},
        "sync": {},
        "rules": {},
        "intel": {},
        "ml": {},
        "dead_letter": {},
    },
    # Task routing
    task_routes={
        "app.workers.tasks.sync_campaign_data": {"queue": "sync"},
        "app.workers.tasks.evaluate_rules": {"queue": "rules"},
        "app.workers.tasks.fetch_competitor_data": {"queue": "intel"},
        "app.workers.tasks.generate_forecast": {"queue": "ml"},
    },
    # Task time limits
    task_time_limit=600,  # 10 minutes hard limit
    task_soft_time_limit=540,  # 9 minutes soft limit (for graceful shutdown)
)

# Beat schedule for periodic tasks
celery_app.conf.beat_schedule = {
    # NOTE: "evaluate-active-rules" and "refresh-competitor-data" are NOT in
    # this static schedule — they are registered behind feature flags below so
    # a deployment can disable either without a code change. Both default on.
    # Sync campaign data every hour
    "sync-all-campaigns": {
        "task": "app.workers.tasks.sync_all_campaigns",
        "schedule": crontab(minute=0),
        "options": {"queue": "sync"},
    },
    # Sync every connected CRM hourly. sync_all_crm_connections dispatches a
    # sync for every CONNECTED row — CRMConnection carries no per-tenant
    # frequency column, so this interval *is* the sync frequency. Offset from
    # sync-all-campaigns at minute 0 so the two hourly sweeps do not pile onto
    # the same beat tick.
    "sync-all-crm-connections": {
        "task": "app.workers.crm_sync_tasks.sync_all_crm_connections",
        "schedule": crontab(minute=15),
        "options": {"queue": "sync"},
    },
    # Dispatch attribution writebacks that are due. This sweep honours each
    # config's next_sync_at and sync_interval_hours, so it is a due-check
    # rather than a sync: running it twice an hour bounds how late a due
    # writeback starts without changing how often any tenant is written back.
    "run-scheduled-crm-writebacks": {
        "task": "app.workers.crm_sync_tasks.run_scheduled_writebacks",
        "schedule": crontab(minute="*/30"),
        "options": {"queue": "default"},
    },
    # Calculate creative fatigue scores daily at 3 AM UTC
    "calculate-fatigue-scores": {
        "task": "app.workers.tasks.calculate_all_fatigue_scores",
        "schedule": crontab(minute=0, hour=3),
        "options": {"queue": "default"},
    },
    # Process audit log queue every minute
    "process-audit-logs": {
        "task": "app.workers.tasks.process_audit_log_queue",
        "schedule": crontab(minute="*"),
        "options": {"queue": "default"},
    },
    # Usage rollup daily at 1 AM UTC
    "calculate-usage-rollup": {
        "task": "app.workers.tasks.calculate_usage_rollup",
        "schedule": crontab(minute=0, hour=1),
        "options": {"queue": "default"},
    },
    # Pipeline health check hourly
    "check-pipeline-health": {
        "task": "app.workers.tasks.check_pipeline_health",
        "schedule": crontab(minute=30),
        "options": {"queue": "default"},
    },
    # Worker liveness heartbeat every minute (INF-003) — Railway can't HTTP-probe
    # the worker, so the API reports its liveness from this Redis heartbeat.
    "worker-heartbeat": {
        "task": "app.workers.tasks.worker_heartbeat",
        "schedule": crontab(minute="*"),
        "options": {"queue": "default"},
    },
    # ROAS anomaly alerts every 30 minutes (the key and task name predate the
    # B-079 removal of the placeholder prediction task from this fan-out).
    "run-all-predictions": {
        "task": "app.workers.tasks.run_all_tenant_predictions",
        "schedule": crontab(minute="*/30"),
        "options": {"queue": "ml"},
    },
    # Nightly KPI rollup + stored forecasts at 05:00 UTC (after the 04:00
    # scores), one generate_forecast per live tenant.
    "generate-daily-forecasts": {
        "task": "app.workers.tasks.generate_daily_forecasts",
        "schedule": crontab(minute=0, hour=5),
        "options": {"queue": "ml"},
    },
    # Nightly campaign scores at 04:00 UTC: yesterday vs the previous 7
    # days, stored in fact_scaling_scores for the Command Center.
    "calculate-daily-scores": {
        "task": "app.workers.tasks.calculate_daily_scores",
        "schedule": crontab(minute=0, hour=4),
        "options": {"queue": "default"},
    },
    # Publish CMS posts whose scheduled time has passed, every minute.
    "publish-scheduled-cms-posts": {
        "task": "app.workers.tasks.publish_scheduled_cms_posts",
        "schedule": crontab(minute="*"),
        "options": {"queue": "default"},
    },
    # Process scheduled WhatsApp messages every minute
    "process-scheduled-whatsapp": {
        "task": "app.workers.tasks.process_scheduled_whatsapp_messages",
        "schedule": crontab(minute="*"),
        "options": {"queue": "default"},
    },
    # Apply approved autopilot actions every 5 minutes. This is a backstop:
    # the approve endpoint dispatches apply_single_action directly, but this
    # sweep guarantees any approved action still gets executed even if a
    # direct dispatch was missed (e.g. broker hiccup at approval time).
    "apply-approved-autopilot-actions": {
        "task": "tasks.schedule_apply_actions_queue",
        "schedule": crontab(minute="*/5"),
        "options": {"queue": "default"},
    },
    # Daily signal-health rollup at 02:00 UTC — aggregates yesterday's
    # platform metrics into FactSignalHealthDaily for every live tenant.
    # This table is what the trust gate, the dashboard trust layer, and
    # the autopilot execution-path health check all read; without the
    # rollup they see permanent no_data.
    "signal-health-daily-rollup": {
        "task": "tasks.schedule_signal_health_rollup",
        "schedule": crontab(hour=2, minute=0),
        "options": {"queue": "default"},
    },
    # Daily attribution-variance rollup at 02:15 UTC — aggregates yesterday's
    # platform-vs-GA attribution variance into FactAttributionVarianceDaily.
    # Offset from the signal-health rollup so they don't contend. Was orphaned
    # (defined but never scheduled), so the table stayed empty (CRM/ATTR).
    "attribution-variance-daily-rollup": {
        "task": "tasks.schedule_attribution_variance_rollup",
        "schedule": crontab(hour=2, minute=15),
        "options": {"queue": "default"},
    },
    # Audience auto-sync sweep every 15 minutes — executes due
    # PlatformAudience schedules (auto_sync + next_sync_at <= now) with
    # triggered_by="schedule". next_sync_at granularity is hours, so a
    # 15-minute sweep keeps syncs within ~15 min of their due time.
    "audience-auto-sync-sweep": {
        "task": "tasks.schedule_audience_auto_sync",
        "schedule": crontab(minute="*/15"),
        "options": {"queue": "sync"},
    },
}


# ---------------------------------------------------------------------------
# Opt-in periodic tasks
# ---------------------------------------------------------------------------
# The campaign-builder connector tasks exist but were never registered on the
# beat schedule (orphaned). They sync ad accounts, refresh OAuth tokens, and
# health-check connectors — all of which hit live platform APIs, so they are
# gated behind a default-off flag. Set ENABLE_CAMPAIGN_BUILDER_BEAT=true once
# connectors/credentials are configured.
if settings.enable_campaign_builder_beat:
    celery_app.conf.beat_schedule.update(
        {
            "sync-all-ad-accounts": {
                "task": "app.workers.campaign_builder_tasks.sync_all_ad_accounts",
                "schedule": crontab(hour=2, minute=0),
                "options": {"queue": "sync"},
            },
            "refresh-expiring-tokens": {
                "task": "app.workers.campaign_builder_tasks.refresh_expiring_tokens",
                "schedule": crontab(hour="*/6"),
                "options": {"queue": "default"},
            },
            "connector-health-check": {
                "task": "app.workers.campaign_builder_tasks.connector_health_check",
                "schedule": crontab(minute="*/30"),
                "options": {"queue": "default"},
            },
        }
    )

# Newsletter scheduled-send sweep — every five minutes, dispatches campaigns
# whose scheduled_at has arrived. Five rather than one: the sweep queries for
# due campaigns on every tick and then sends live email, and per-minute
# granularity buys nothing for a scheduled newsletter while multiplying both
# the query load and the blast radius of a bad campaign. The manual send
# endpoint dispatches independently of this beat, so
# ENABLE_NEWSLETTER_BEAT=false stops scheduled sends without disabling sending.
if settings.enable_newsletter_beat:
    celery_app.conf.beat_schedule["process-scheduled-newsletters"] = {
        "task": "app.workers.newsletter_tasks.process_scheduled_campaigns",
        "schedule": crontab(minute="*/5"),
        "options": {"queue": "default"},
    }

# Scheduled since ff6823ca reconciled the evaluator with the flat
# ``condition_field/operator/value`` schema (it previously read a non-existent
# ``rule.conditions`` and raised AttributeError on every 15-minute tick).
# Set FEATURE_AUTOMATION_RULES=false to disable.
if settings.feature_automation_rules:
    celery_app.conf.beat_schedule["evaluate-active-rules"] = {
        "task": "app.workers.tasks.evaluate_all_rules",
        "schedule": crontab(minute="*/15"),
        "options": {"queue": "rules"},
    }

# The knowledge graph is only scheduled where it is enabled, and it is enabled
# per environment only after scripts/backfill_knowledge_graph.py has actually
# run there. Syncing the last 90 minutes into a graph that was never backfilled
# leaves a graph containing the last 90 minutes, which reads as a complete
# graph of a very quiet tenant.
if settings.feature_knowledge_graph:
    celery_app.conf.beat_schedule["sync-knowledge-graph"] = {
        "task": "app.workers.tasks.sync_knowledge_graph_incremental",
        "schedule": crontab(minute="*/30"),
        "options": {"queue": "default"},
    }

# Scheduled since _apply_scan_result stopped fabricating spend/impressions/CTR
# and started writing only what scan_competitor sources — site metadata, social
# links, and the Meta Ad Library active-ad count. Without a Meta Graph token in
# settings.meta_access_token the scan still runs, but records
# data_source="website_scrape" and leaves the ad count None rather than 0.
# Set FEATURE_COMPETITOR_INTEL=false to disable.
# Drip execution sweep — claims enrollments whose next_due_at has arrived and
# dispatches one advance task per row.
#
# Five minutes, not one, for the same reason as the newsletter sweep: the tick
# queries for due work and then sends live email, and a wait step measured in
# hours gains nothing from per-minute granularity. Steps with no wait chain
# themselves immediately rather than waiting for the next tick, so a
# trigger -> condition -> email run still sends within seconds of enrollment.
#
# Off by default with the rest of drip: the flag gates the schedule, not the
# task registration, so an operator can still drain in-flight enrollments by
# hand after switching the feature off.
if settings.feature_drip_campaigns:
    celery_app.conf.beat_schedule["process-due-drip-steps"] = {
        "task": "app.workers.drip_tasks.process_due_drip_steps",
        "schedule": crontab(minute="*/5"),
        "options": {"queue": "default"},
    }
    # The two triggers with no inbound event to react to. The CDP-event
    # triggers are dispatched from the ingestion path instead, so they need no
    # schedule; these are swept because the thing that happened is that nothing
    # happened. Daily, well outside working hours: both mail real people, and
    # neither is time-critical to the hour.
    celery_app.conf.beat_schedule["drip-inactivity-scan"] = {
        "task": "app.workers.drip_tasks.enroll_inactive_profiles",
        "schedule": crontab(minute=0, hour=7),
        "options": {"queue": "default"},
    }
    celery_app.conf.beat_schedule["drip-roas-drop-scan"] = {
        "task": "app.workers.drip_tasks.enroll_on_roas_drop",
        "schedule": crontab(minute=30, hour=7),
        "options": {"queue": "default"},
    }

if settings.feature_competitor_intel:
    celery_app.conf.beat_schedule["refresh-competitor-data"] = {
        "task": "app.workers.tasks.refresh_all_competitors",
        "schedule": crontab(minute=0, hour="*/6"),
        "options": {"queue": "intel"},
    }


# ---------------------------------------------------------------------------
# Dead-letter callback — routes permanently failed tasks to the DLQ
# ---------------------------------------------------------------------------
def _on_task_failure(self, exc, task_id, args, kwargs, einfo):
    """Called when a task exhausts all retries.  Publishes metadata to the
    dead_letter queue so failures are never silently lost."""
    import json
    import logging

    dl_logger = logging.getLogger("celery.dead_letter")
    dl_logger.error("Task %s[%s] permanently failed: %s", self.name, task_id, exc)

    try:
        celery_app.send_task(
            "dead_letter_sink",
            queue="dead_letter",
            kwargs={
                "original_task": self.name,
                "task_id": task_id,
                "args": json.dumps(args, default=str),
                "kwargs": json.dumps(kwargs, default=str),
                "exception": str(exc),
                "traceback": str(einfo) if einfo else None,
            },
        )
    except Exception:
        dl_logger.exception("Could not publish to dead_letter queue")


# ---------------------------------------------------------------------------
# Per-tenant PII DEK-cache bootstrap [AUTH-05]
# ---------------------------------------------------------------------------
@worker_process_init.connect
def _init_worker_pii_dek_cache(**_kwargs):
    """Preload the per-tenant DEK cache in each prefork worker child.

    The API preloads DEKs in its FastAPI lifespan (``app.main``); worker
    processes get the same bootstrap here, or any task that decrypts
    DEK-encrypted PII would fail with an empty cache. Never raises — on a
    key-store hiccup the worker starts anyway and affected tenants fall
    back to the legacy global-derived key (dual-read).

    The cache is a point-in-time snapshot per child: tenants provisioned
    after this fires are missing until the child is recycled
    (``--max-tasks-per-child`` bounds that window). Acceptable today — no
    worker code decrypts user PII yet; refresh-on-miss is future work.
    """
    import asyncio
    import logging

    logger = logging.getLogger("celery.pii_keys")

    async def _bootstrap() -> dict:
        from app.core import pii_keys
        from app.db import session as db_session

        # Fresh event loop: drop any pooled connections bound to another
        # loop (same guard every task coroutine uses), and dispose again on
        # the way out so task loops start clean.
        await db_session.dispose_stale_async_pool()
        try:
            async with db_session.async_session_factory() as db:
                return await pii_keys.initialize_pii_keys(db)
        finally:
            await db_session.async_engine.dispose()

    try:
        result = asyncio.run(_bootstrap())
        logger.info(
            "worker_pii_keys_ready loaded=%s provisioned=%s",
            result.get("loaded"),
            result.get("provisioned"),
        )
    except Exception as exc:
        # Include the type: e.g. fernet.InvalidToken has an EMPTY str(), which
        # would otherwise log a blank reason (bit us: a worker missing
        # PII_ENCRYPTION_KEY logged nothing actionable).
        logger.warning("worker_pii_keys_init_failed: %s: %s", type(exc).__name__, exc)


# ---------------------------------------------------------------------------
# Task decorators for common patterns
# ---------------------------------------------------------------------------
def retriable_task(**kwargs):
    """Decorator for tasks with exponential backoff retry."""
    default_kwargs = {
        "bind": True,
        "autoretry_for": (Exception,),
        "retry_backoff": True,
        "retry_backoff_max": 600,
        "retry_jitter": True,
        "max_retries": 3,
        "on_failure": _on_task_failure,
    }
    default_kwargs.update(kwargs)
    return celery_app.task(**default_kwargs)


def idempotent_task(**kwargs):
    """Decorator for idempotent tasks (safe to retry)."""
    kwargs.setdefault("acks_late", True)
    kwargs.setdefault("reject_on_worker_lost", True)
    kwargs.setdefault("on_failure", _on_task_failure)
    return celery_app.task(**kwargs)


# Sink task that simply stores DLQ entries (logged for now; can be extended
# to persist to a database table for dashboard visibility).
@celery_app.task(name="dead_letter_sink", queue="dead_letter", ignore_result=True)
def dead_letter_sink(**payload):
    """Store dead-letter entries.  Override this task to write to a DB table."""
    import logging

    logging.getLogger("celery.dead_letter").warning(
        "Dead letter received: task=%s id=%s error=%s",
        payload.get("original_task"),
        payload.get("task_id"),
        payload.get("exception"),
    )
