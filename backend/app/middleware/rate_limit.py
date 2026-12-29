# =============================================================================
# Stratum AI - Rate Limiting Middleware
# =============================================================================
"""
Fixed-window rate limiting using Redis (distributed) with in-memory fallback.

Uses Redis INCR + EXPIRE for accurate, distributed counting across multiple
API workers. Falls back to a local in-memory token bucket when Redis is
unavailable so the middleware never blocks startup.
"""

import time
from typing import Any, Callable, Optional

import redis.asyncio as aioredis
from fastapi import Request, Response, status
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.types import ASGIApp

from app.core.config import settings
from app.core.logging import get_logger

logger = get_logger(__name__)

# Liveness probes, not traffic. Every other middleware in this package already
# exempts them (audit, csrf, request_logging, tenant); the rate limiter did
# not, so the container healthcheck — which polls from inside the container and
# therefore always presents the same client IP — spent its own budget and then
# reported the API unhealthy.
_EXEMPT_PATHS: frozenset[str] = frozenset(
    {
        "/health",
        "/health/ready",
        "/health/live",
    }
)


# =============================================================================
# In-Memory Fallback (used when Redis is unavailable)
# =============================================================================


class TokenBucket:
    """Token bucket implementation for local fallback rate limiting."""

    def __init__(self, rate: float, capacity: int):
        self.rate = rate
        self.capacity = capacity
        self.tokens = float(capacity)
        self.last_update = time.monotonic()

    def consume(self, tokens: int = 1) -> bool:
        now = time.monotonic()
        elapsed = now - self.last_update
        self.last_update = now
        self.tokens = min(self.capacity, self.tokens + elapsed * self.rate)
        if self.tokens >= tokens:
            self.tokens -= tokens
            return True
        return False

    @property
    def remaining(self) -> int:
        return int(self.tokens)


# =============================================================================
# Rate Limit Middleware
# =============================================================================


class RateLimitMiddleware(BaseHTTPMiddleware):
    """
    Distributed rate limiting middleware.

    Strategy:
    - **Redis available** → fixed-window counter via INCR + EXPIRE.
      Shared across all workers / containers.
    - **Redis unavailable** → per-process token bucket (graceful degradation).

    Features:
    - Per-IP rate limiting
    - Per-user rate limiting (when authenticated)
    - Configurable limits and burst sizes
    - Rate limit headers in responses
    """

    def __init__(
        self,
        app: ASGIApp,
        requests_per_minute: int = 100,
        burst_size: int = 20,
    ):
        super().__init__(app)
        self.requests_per_minute = requests_per_minute
        self.burst_size = burst_size
        self.rate_per_second = requests_per_minute / 60.0
        self.window_seconds = 60  # fixed 1-minute window

        # Stricter limits for authentication endpoints to prevent brute force
        self._auth_limits: dict[str, dict[str, Any]] = {
            "/api/v1/auth/login": {"rpm": 10, "burst": 5},
            "/api/v1/auth/register": {"rpm": 10, "burst": 5},
            "/api/v1/auth/refresh": {"rpm": 20, "burst": 10},
            # Own counter ("bucket"): logouts must not be refused because the
            # same IP (an office NAT) used up the shared login/refresh budget,
            # nor eat into it.
            "/api/v1/auth/revoke": {"rpm": 20, "burst": 10, "bucket": "auth-revoke"},
            "/api/v1/auth/forgot-password": {"rpm": 5, "burst": 3},
        }

        # Redis client (lazy-init on first request)
        self._redis: Optional[aioredis.Redis] = None
        self._redis_available: Optional[bool] = None  # None = not yet tested

        # Fallback: in-memory buckets
        self._buckets: dict[str, TokenBucket] = {}
        self._bucket_cleanup_interval = 300
        self._last_cleanup = time.monotonic()

    # --------------------------------------------------------------------- #
    # Redis helpers
    # --------------------------------------------------------------------- #
    async def _get_redis(self) -> Optional[aioredis.Redis]:
        """Return a working Redis connection, or None."""
        if self._redis_available is False:
            return None

        if self._redis is None:
            try:
                self._redis = aioredis.from_url(
                    settings.redis_url,
                    decode_responses=True,
                    socket_connect_timeout=1,
                )
                await self._redis.ping()
                self._redis_available = True
                logger.info("rate_limiter_redis_connected")
            except (ConnectionError, TimeoutError, OSError) as exc:
                logger.warning(
                    "rate_limiter_redis_unavailable",
                    error=str(exc),
                    detail="Falling back to in-memory rate limiter",
                )
                self._redis = None
                self._redis_available = False
                return None

        return self._redis

    async def _check_redis(
        self, client_id: str, auth_limit: dict | None = None
    ) -> tuple[bool, int]:
        """
        Fixed-window counter in Redis.

        Returns (allowed: bool, remaining: int).
        """
        redis_client = await self._get_redis()
        if redis_client is None:
            raise ConnectionError("Redis not available")

        rpm = auth_limit["rpm"] if auth_limit else self.requests_per_minute
        key = f"rl:{client_id}"
        pipe = redis_client.pipeline()
        pipe.incr(key)
        # nx=True: set the TTL only when the key has none, i.e. on the request
        # that opened this window. A bare EXPIRE re-arms the TTL on *every*
        # request, so any client sending at least one request per window keeps
        # pushing expiry out of reach — the counter then climbs without bound
        # and, once past `rpm`, that client is blocked permanently rather than
        # for a minute. Requires Redis >= 7.0 (compose pins redis:7-alpine).
        pipe.expire(key, self.window_seconds, nx=True)
        results = await pipe.execute()

        current_count: int = results[0]
        remaining = max(0, rpm - current_count)
        allowed = current_count <= rpm

        return allowed, remaining

    # --------------------------------------------------------------------- #
    # In-memory fallback helpers
    # --------------------------------------------------------------------- #
    def _get_bucket(
        self, client_id: str, auth_limit: dict | None = None
    ) -> TokenBucket:
        if client_id not in self._buckets:
            # Use aggressive limits in fallback mode (1/4 of normal) since
            # each worker process has its own bucket — N workers = N * limit
            burst = auth_limit["burst"] if auth_limit else self.burst_size
            rpm = auth_limit["rpm"] if auth_limit else self.requests_per_minute
            fallback_rate = (rpm / 60.0) / 4
            fallback_capacity = max(1, burst // 4)
            self._buckets[client_id] = TokenBucket(
                rate=fallback_rate,
                capacity=fallback_capacity,
            )
        return self._buckets[client_id]

    def _maybe_cleanup(self) -> None:
        now = time.monotonic()
        if now - self._last_cleanup > self._bucket_cleanup_interval:
            self._last_cleanup = now
            to_remove = [
                cid for cid, b in self._buckets.items() if b.tokens >= self.burst_size
            ]
            for cid in to_remove:
                del self._buckets[cid]
            if to_remove:
                logger.debug("rate_limit_cleanup", removed_count=len(to_remove))

    # --------------------------------------------------------------------- #
    # Dispatch
    # --------------------------------------------------------------------- #
    async def dispatch(self, request: Request, call_next: Callable) -> Response:
        """Apply rate limiting to the request."""
        path = request.url.path
        if path in _EXEMPT_PATHS:
            return await call_next(request)

        auth_limit = self._get_auth_limit(path)
        client_id = self._get_client_identifier(request)

        # Use stricter auth limits if path matches
        if auth_limit:
            client_id = f"{auth_limit.get('bucket', 'auth')}:{client_id}"

        # Try Redis first, fall back to in-memory
        try:
            allowed, remaining = await self._check_redis(client_id, auth_limit)
        except (ConnectionError, TimeoutError, OSError):
            # Redis unavailable — use local token bucket with aggressive limits
            logger.warning("rate_limiter_redis_fallback", client_id=client_id)
            bucket = self._get_bucket(client_id, auth_limit)
            allowed = bucket.consume()
            remaining = bucket.remaining
            self._maybe_cleanup()

        if not allowed:
            logger.warning(
                "rate_limit_exceeded",
                client_id=client_id,
                path=path,
            )
            limit_val = auth_limit["rpm"] if auth_limit else self.requests_per_minute
            return self._rate_limit_response(remaining, limit_val)

        response = await call_next(request)

        # Add standard rate limit headers
        limit_val = auth_limit["rpm"] if auth_limit else self.requests_per_minute
        response.headers["X-RateLimit-Limit"] = str(limit_val)
        response.headers["X-RateLimit-Remaining"] = str(remaining)
        response.headers["X-RateLimit-Reset"] = str(
            int(time.time()) + self.window_seconds
        )

        return response

    # --------------------------------------------------------------------- #
    # Helpers
    # --------------------------------------------------------------------- #
    def _get_client_identifier(self, request: Request) -> str:
        """Uses user_id if authenticated, otherwise IP address."""
        user_id = getattr(request.state, "user_id", None)
        if user_id:
            return f"user:{user_id}"
        return f"ip:{self._get_client_ip(request)}"

    def _get_client_ip(self, request: Request) -> str:
        """Extract client IP, only trusting proxy headers from known sources.

        X-Forwarded-For is only used when the direct client is a known
        proxy (private network or loopback). Otherwise, the direct
        connection IP is used to prevent header spoofing.
        """
        client_ip = request.client.host if request.client else "unknown"

        # Only trust proxy headers if the direct connection is from a trusted proxy
        trusted_prefixes = (
            "10.",
            "172.16.",
            "172.17.",
            "172.18.",
            "172.19.",
            "172.20.",
            "172.21.",
            "172.22.",
            "172.23.",
            "172.24.",
            "172.25.",
            "172.26.",
            "172.27.",
            "172.28.",
            "172.29.",
            "172.30.",
            "172.31.",
            "192.168.",
            "127.",
            "::1",
        )
        is_trusted_proxy = any(client_ip.startswith(p) for p in trusted_prefixes)

        if is_trusted_proxy:
            forwarded = request.headers.get("X-Forwarded-For")
            if forwarded:
                # Take the rightmost untrusted IP (closest to the proxy)
                ips = [ip.strip() for ip in forwarded.split(",")]
                for ip in reversed(ips):
                    if not any(ip.startswith(p) for p in trusted_prefixes):
                        return ip
                return ips[0]
            real_ip = request.headers.get("X-Real-IP")
            if real_ip:
                return real_ip

        return client_ip

    def _get_auth_limit(self, path: str) -> dict | None:
        """Return stricter limit config for auth endpoints, or None."""
        for prefix, limit in self._auth_limits.items():
            if path.startswith(prefix):
                return limit
        return None

    def _rate_limit_response(
        self, remaining: int, limit: int | None = None
    ) -> JSONResponse:
        """Create rate limit exceeded response."""
        retry_after = self.window_seconds
        limit_val = limit if limit is not None else self.requests_per_minute

        return JSONResponse(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            content={
                "success": False,
                "error": "Rate limit exceeded",
                "message": f"Too many requests. Please retry after {retry_after} seconds.",
                "retry_after": retry_after,
            },
            headers={
                "Retry-After": str(retry_after),
                "X-RateLimit-Limit": str(limit_val),
                "X-RateLimit-Remaining": "0",
            },
        )
