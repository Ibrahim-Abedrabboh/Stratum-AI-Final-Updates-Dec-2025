# =============================================================================
# Stratum AI - CMS Publishing Tasks
# =============================================================================
"""
Background tasks for CMS content publishing and scheduling.

CMS content is platform-wide (no tenant_id), so these tasks run without a
tenant scope. Versions are created by the CMS API (restore flow); the old
publish_cms_post / create_cms_post_version tasks wrote columns that do not
exist, were never called, and were removed (B-079).
"""

from datetime import UTC, datetime

import httpx
from celery import shared_task
from celery.utils.log import get_task_logger
from sqlalchemy import select

from app.db.session import SyncSessionLocal
from app.models.cms import CMSPost, CMSPostStatus, CMSWorkflowAction, CMSWorkflowLog

logger = get_task_logger(__name__)

# Upper bound on posts published per sweep run (the sweep runs every minute).
PUBLISH_BATCH_SIZE = 100


# Explicit name so the beat entry matches the registered task.
@shared_task(name="app.workers.tasks.publish_scheduled_cms_posts")
def publish_scheduled_cms_posts() -> dict[str, int]:
    """Publish scheduled CMS posts whose publish time has passed.

    Mirrors POST /cms/admin/posts/{id}/publish: status PUBLISHED,
    published_at set, and a PUBLISHED workflow-log entry (performed by
    "system"). Rows are claimed with FOR UPDATE SKIP LOCKED, so overlapping
    runs never publish a post twice. The CDN purge runs after the commit
    and is best-effort.
    """
    now = datetime.now(UTC)
    published = []

    with SyncSessionLocal() as db:
        due = (
            db.execute(
                select(CMSPost)
                .where(
                    CMSPost.status == CMSPostStatus.SCHEDULED.value,
                    CMSPost.scheduled_at.is_not(None),
                    CMSPost.scheduled_at <= now,
                    CMSPost.is_deleted == False,  # noqa: E712
                )
                .order_by(CMSPost.scheduled_at)
                .limit(PUBLISH_BATCH_SIZE)
                .with_for_update(skip_locked=True)
            )
            .scalars()
            .all()
        )

        for post in due:
            post.status = CMSPostStatus.PUBLISHED.value
            post.published_at = now
            db.add(
                CMSWorkflowLog(
                    post_id=post.id,
                    action=CMSWorkflowAction.PUBLISHED.value,
                    from_status=CMSPostStatus.SCHEDULED.value,
                    to_status=CMSPostStatus.PUBLISHED.value,
                    performed_by_id=None,
                    performed_by_role="system",
                    comment="Published on schedule",
                    version_number=post.version,
                    extra_data={"scheduled_at": post.scheduled_at.isoformat()},
                )
            )
            published.append(post)

        db.commit()

        for post in published:
            _invalidate_cdn_cache(post)
            logger.info(f"Published scheduled CMS post {post.id}")

    return {"published": len(published)}


def _invalidate_cdn_cache(post) -> None:
    """Invalidate CDN cache for a published post.

    Supports Cloudflare, CloudFront, and Fastly. Configured via
    CDN_PROVIDER, CDN_API_KEY, CDN_ZONE_ID, and CDN_BASE_URL env vars.
    Silently returns if no CDN provider is configured.
    """
    from app.core.config import settings

    if not settings.cdn_provider:
        return

    paths = [
        f"/blog/{post.slug}",
        f"/api/v1/cms/posts/{post.slug}",
        "/blog",
        "/sitemap.xml",
    ]

    try:
        if settings.cdn_provider == "cloudflare":
            _purge_cloudflare(paths, settings)
        elif settings.cdn_provider == "cloudfront":
            _purge_cloudfront(paths, settings)
        elif settings.cdn_provider == "fastly":
            _purge_fastly(paths, settings)

        logger.info(
            "CDN cache invalidated for post '%s' via %s (%d paths)",
            post.slug,
            settings.cdn_provider,
            len(paths),
        )
    except (
        ConnectionError,
        TimeoutError,
        OSError,
        RuntimeError,
        httpx.HTTPError,
    ) as e:
        # Cache invalidation is best-effort; never fail the publish
        logger.warning("CDN cache invalidation failed for post '%s': %s", post.slug, e)


def _purge_cloudflare(paths: list[str], settings) -> None:
    """Purge cached files from Cloudflare by URL.

    Uses the Cloudflare Zone Purge API:
    POST /client/v4/zones/{zone_id}/purge_cache
    """
    import httpx

    if not settings.cdn_api_key or not settings.cdn_zone_id:
        logger.warning("Cloudflare purge skipped: CDN_API_KEY and CDN_ZONE_ID required")
        return

    base = (settings.cdn_base_url or "").rstrip("/")
    files = [f"{base}{path}" for path in paths] if base else paths

    url = (
        f"https://api.cloudflare.com/client/v4/zones/{settings.cdn_zone_id}/purge_cache"
    )
    with httpx.Client(timeout=10.0) as client:
        resp = client.post(
            url,
            headers={
                "Authorization": f"Bearer {settings.cdn_api_key}",
                "Content-Type": "application/json",
            },
            json={"files": files},
        )
        resp.raise_for_status()

    body = resp.json()
    if not body.get("success"):
        errors = body.get("errors", [])
        raise RuntimeError(f"Cloudflare purge failed: {errors}")


def _purge_cloudfront(paths: list[str], settings) -> None:
    """Create a CloudFront invalidation for the given paths.

    Uses boto3 to call CreateInvalidation on the configured distribution.
    """
    import boto3

    if not settings.cdn_zone_id:
        logger.warning(
            "CloudFront purge skipped: CDN_ZONE_ID (distribution ID) required"
        )
        return

    client = boto3.client("cloudfront")
    import time as _time

    caller_ref = f"cms-{int(_time.time())}"

    client.create_invalidation(
        DistributionId=settings.cdn_zone_id,
        InvalidationBatch={
            "Paths": {
                "Quantity": len(paths),
                "Items": paths,
            },
            "CallerReference": caller_ref,
        },
    )


def _purge_fastly(paths: list[str], settings) -> None:
    """Purge cached URLs from Fastly using their Purge API.

    Sends one POST per path to the single-URL purge endpoint.
    """
    import httpx

    if not settings.cdn_api_key:
        logger.warning("Fastly purge skipped: CDN_API_KEY required")
        return

    base = (settings.cdn_base_url or "").rstrip("/")
    if not base:
        logger.warning(
            "Fastly purge skipped: CDN_BASE_URL required for full purge URLs"
        )
        return

    headers = {
        "Fastly-Key": settings.cdn_api_key,
        "Accept": "application/json",
    }

    with httpx.Client(timeout=10.0) as client:
        for path in paths:
            purge_url = f"{base}{path}"
            resp = client.request("PURGE", purge_url, headers=headers)
            resp.raise_for_status()
