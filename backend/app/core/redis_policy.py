# =============================================================================
# Stratum AI - Redis eviction policy check
# =============================================================================
"""
Warn when the live Redis may evict keys.

Redis holds session revocations and the token blacklist, webhook replay
markers, the Celery queues and the audit-log queue. With an evicting
``maxmemory-policy`` (``allkeys-*`` or ``volatile-*``), memory pressure drops
any of them without an error: a revoked session works again, a webhook can be
processed twice, queued tasks and audit entries vanish. The repository's
compose files run ``noeviction``, so a full Redis refuses writes loudly
instead. Managed Redis (Railway in production) is configured outside the
repo, so the app checks the live setting at startup and logs an error.
"""

from typing import Any, Optional

from redis.exceptions import RedisError

from app.core.logging import get_logger

logger = get_logger(__name__)

SAFE_POLICY = "noeviction"


async def check_redis_eviction_policy(client: Any) -> Optional[str]:
    """Return the live ``maxmemory_policy`` and log an error if it can evict.

    Uses ``INFO memory`` rather than ``CONFIG GET``, which managed Redis often
    disables. A Redis with no memory limit (``maxmemory`` 0) never evicts, so
    its policy is harmless. Never raises: an unreachable Redis is reported by
    the readiness check, not here.
    """
    try:
        info = await client.info("memory")
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.warning("redis_eviction_policy_unchecked", error_type=type(exc).__name__)
        return None

    policy = info.get("maxmemory_policy")
    try:
        maxmemory = int(info.get("maxmemory") or 0)
    except (TypeError, ValueError):
        maxmemory = 0

    if maxmemory > 0 and policy != SAFE_POLICY:
        logger.error(
            "redis_eviction_policy_unsafe",
            policy=policy,
            maxmemory_bytes=maxmemory,
            detail=(
                "Redis can silently evict session revocations, webhook replay "
                "markers, Celery tasks and audit entries under memory pressure. "
                "Set maxmemory-policy to noeviction."
            ),
        )
    else:
        logger.info(
            "redis_eviction_policy_ok", policy=policy, maxmemory_bytes=maxmemory
        )
    return policy
