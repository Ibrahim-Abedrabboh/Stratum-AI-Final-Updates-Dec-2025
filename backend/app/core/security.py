# =============================================================================
# Stratum AI - Security Module
# =============================================================================
"""
Security utilities including JWT handling, password hashing, and PII encryption.
Implements GDPR-compliant encryption for sensitive data.
"""

import asyncio
import base64
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Optional, Union

import jwt
import redis.asyncio as aioredis
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from jwt.exceptions import PyJWTError as JWTError
from passlib.context import CryptContext
from redis.exceptions import RedisError

from app.core.config import settings

# Shared Redis connection pool — avoids creating a new connection per call
_redis_pool: aioredis.Redis | None = None
_redis_pool_lock: asyncio.Lock | None = None


def _get_redis_lock() -> asyncio.Lock:
    """Lazily create the asyncio lock (must be created inside a running loop)."""
    global _redis_pool_lock
    if _redis_pool_lock is None:
        _redis_pool_lock = asyncio.Lock()
    return _redis_pool_lock


async def get_redis_pool() -> aioredis.Redis:
    """Return a shared Redis connection pool for security operations."""
    global _redis_pool
    if _redis_pool is not None:
        return _redis_pool

    async with _get_redis_lock():
        # Double-check after acquiring the lock
        if _redis_pool is None:
            _redis_pool = aioredis.from_url(
                settings.redis_url,
                decode_responses=True,
                max_connections=20,
            )
    return _redis_pool


# Password hashing context
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


def _truncate_for_bcrypt(password: str) -> str:
    """Truncate password to 72 bytes (bcrypt max) without splitting multi-byte chars."""
    return password.encode("utf-8")[:72].decode("utf-8", errors="ignore")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against its hash."""
    return pwd_context.verify(_truncate_for_bcrypt(plain_password), hashed_password)


def get_password_hash(password: str) -> str:
    """Generate password hash using bcrypt."""
    return pwd_context.hash(_truncate_for_bcrypt(password))


def create_access_token(
    subject: Union[str, int],
    expires_delta: Optional[timedelta] = None,
    additional_claims: Optional[dict[str, Any]] = None,
) -> str:
    """
    Create a JWT access token.

    Args:
        subject: The subject (usually user_id) to encode
        expires_delta: Optional custom expiration time
        additional_claims: Additional JWT claims to include

    Returns:
        Encoded JWT token string
    """
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            minutes=settings.access_token_expire_minutes
        )

    to_encode = {
        "sub": str(subject),
        "exp": expire,
        "iat": datetime.now(timezone.utc),
        "type": "access",
    }

    if additional_claims:
        to_encode.update(additional_claims)

    return jwt.encode(
        to_encode, settings.jwt_secret_key, algorithm=settings.jwt_algorithm
    )


def create_refresh_token(
    subject: Union[str, int],
    expires_delta: Optional[timedelta] = None,
    tenant_id: Optional[int] = None,
) -> str:
    """
    Create a JWT refresh token.

    Args:
        subject: The subject (usually user_id) to encode
        expires_delta: Optional custom expiration time
        tenant_id: The workspace the session is in (the tenant of the access
            token issued with it). Lets /auth/revoke audit a logout in that
            workspace and makes the token subject to that tenant's cutoff.

    Returns:
        Encoded JWT refresh token string
    """
    if expires_delta:
        expire = datetime.now(timezone.utc) + expires_delta
    else:
        expire = datetime.now(timezone.utc) + timedelta(
            days=settings.refresh_token_expire_days
        )

    to_encode = {
        "sub": str(subject),
        "exp": expire,
        "iat": datetime.now(timezone.utc),
        "type": "refresh",
        "jti": secrets.token_urlsafe(32),  # Unique token ID for revocation
    }
    if tenant_id is not None:
        to_encode["tenant_id"] = int(tenant_id)

    return jwt.encode(
        to_encode, settings.jwt_secret_key, algorithm=settings.jwt_algorithm
    )


def decode_token(token: str) -> Optional[dict[str, Any]]:
    """
    Decode and validate a JWT token.

    Args:
        token: The JWT token to decode

    Returns:
        Decoded token payload or None if invalid
    """
    # A JWT is unpadded base64url (RFC 7515), but PyJWT also accepts "="
    # padding. The blacklist is keyed on the token's text, so a padded copy of
    # a signed-out token would verify and not be found there.
    if "=" in token:
        return None

    try:
        payload = jwt.decode(
            token, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm]
        )
        return payload
    except (JWTError, jwt.DecodeError, jwt.ExpiredSignatureError):
        return None


# =============================================================================
# PII Encryption (GDPR Compliance)
# =============================================================================


def _get_pii_salt(tenant_id: int | None = None) -> bytes:
    """Return the salt used for PII key derivation.

    Uses a per-tenant salt when tenant_id is provided, derived from
    the master encryption key and tenant identifier to prevent
    cross-tenant rainbow table attacks.
    """
    base_salt = b"stratum_ai_pii_salt_v2"
    if tenant_id is not None:
        return hashlib.sha256(base_salt + str(tenant_id).encode()).digest()
    return base_salt


def _get_fernet_key(tenant_id: int | None = None) -> bytes:
    """
    Derive a Fernet-compatible key from the encryption key setting.
    Uses PBKDF2 for key derivation.
    """
    # Use a fixed salt for deterministic key derivation
    # In production, consider using a per-tenant salt stored securely
    salt = _get_pii_salt(tenant_id)

    kdf = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=100000,
    )

    key = base64.urlsafe_b64encode(kdf.derive(settings.pii_encryption_key.encode()))
    return key


def encrypt_pii(plaintext: str, tenant_id: int | None = None) -> str:
    """
    Encrypt PII data using Fernet symmetric encryption.

    Args:
        plaintext: The sensitive data to encrypt
        tenant_id: Optional tenant ID for per-tenant key derivation

    Returns:
        Base64-encoded encrypted string
    """
    if not plaintext:
        return ""

    # Prefer the tenant's own data-encryption key (AUTH-05); fall back to the
    # legacy global-derived key when the tenant has no provisioned DEK cached
    # (e.g. tenant_id is None, or key store not yet initialized).
    from app.core.pii_keys import get_cached_dek

    dek = get_cached_dek(tenant_id)
    fernet = Fernet(dek) if dek is not None else Fernet(_get_fernet_key(tenant_id))
    encrypted = fernet.encrypt(plaintext.encode("utf-8"))
    return base64.urlsafe_b64encode(encrypted).decode("utf-8")


def decrypt_pii(ciphertext: str, tenant_id: int | None = None) -> str:
    """
    Decrypt PII data.

    Raises ``ValueError`` if decryption fails (e.g. the data is corrupted or
    was encrypted with a different key). It deliberately never returns the
    ciphertext as-is, so encrypted data cannot leak into contexts that expect
    decrypted values (logs, API responses). Empty input returns "".

    Args:
        ciphertext: The encrypted data to decrypt
        tenant_id: Optional tenant ID for per-tenant key derivation

    Returns:
        Decrypted plaintext string

    Raises:
        ValueError: If the ciphertext cannot be decrypted.
    """
    if not ciphertext:
        return ""

    from app.core.pii_keys import get_cached_dek

    try:
        raw = base64.urlsafe_b64decode(ciphertext.encode("utf-8"))

        # Dual-read (AUTH-05): try the tenant's own DEK first, then fall back to
        # the legacy global-derived key so data written before the tenant was
        # provisioned still decrypts. No mass re-encryption required.
        dek = get_cached_dek(tenant_id)
        keys = []
        if dek is not None:
            keys.append(dek)
        keys.append(_get_fernet_key(tenant_id))
        # Legacy data was written under the true-global key (tenant_id=None,
        # base salt only). When a tenant is supplied, _get_fernet_key(tenant_id)
        # is tenant-salted and will NOT match that data, so try the true-global
        # key last. (When tenant_id is None the two are identical — no need to
        # add a duplicate.)
        if tenant_id is not None:
            keys.append(_get_fernet_key(None))

        last_exc: Exception | None = None
        for key in keys:
            try:
                return Fernet(key).decrypt(raw).decode("utf-8")
            except InvalidToken as exc:
                last_exc = exc
        raise last_exc if last_exc is not None else InvalidToken()
    except Exception as exc:
        # Never silently return ciphertext as plaintext — that leaks encrypted
        # data into contexts that expect decrypted values (logs, API responses).
        raise ValueError(
            f"PII decryption failed: {type(exc).__name__}. "
            "Data may be corrupted or encrypted with a different key."
        ) from exc


def looks_like_pii_ciphertext(value: str) -> bool:
    """Heuristic: does ``value`` have the shape of ``encrypt_pii`` output?

    ``encrypt_pii`` returns urlsafe-base64 of a Fernet token, and every
    Fernet token starts with the version byte 0x80 — base64 ``gAAAA``. A
    real name/email cannot match this accidentally, so callers can
    distinguish undecryptable *ciphertext* (must never be echoed into API
    responses) from genuine pre-encryption *plaintext* rows (safe to show).
    """
    if not value:
        return False
    try:
        return base64.urlsafe_b64decode(value.encode("utf-8")).startswith(b"gAAAA")
    except (ValueError, TypeError):
        return False


def hash_pii_for_lookup(value: str) -> str:
    """
    Create a deterministic hash of PII for lookup purposes.
    This allows searching encrypted data without decryption.

    Args:
        value: The PII value to hash

    Returns:
        Hex-encoded SHA256 hash
    """
    salted = f"{settings.pii_encryption_key}:{value}".encode("utf-8")
    return hashlib.sha256(salted).hexdigest()


def anonymize_pii(value: str) -> str:
    """
    Anonymize PII data for GDPR "Right to be Forgotten".
    Replaces the value with a non-reversible anonymized version.

    Args:
        value: The PII value to anonymize

    Returns:
        Anonymized string
    """
    # Generate a random anonymized ID
    random_suffix = secrets.token_hex(8)
    return f"ANONYMIZED_{random_suffix}"


def mask_email(email: Optional[str]) -> str:
    """Mask an email address for logging.

    ``anonymize_pii`` is not the tool for this — it returns a random
    ``ANONYMIZED_<hex>`` placeholder, which is right for erasure and useless in
    a log line someone is trying to read.

    Application logs holding addresses are personal data, and they sit outside
    the Fernet boundary and outside GDPR erasure: deleting a user does not
    touch the log that recorded their invite. Keeping the domain preserves what
    operators actually debug with — delivery, SPF/DKIM, provider outages —
    while dropping the identifying local part.

        alice@example.com  ->  a***@example.com
    """
    if not email or "@" not in email:
        return "***"
    local, _, domain = email.partition("@")
    return f"{local[:1]}***@{domain}" if local else f"***@{domain}"


def mask_phone(phone: Optional[str]) -> str:
    """Mask a phone number for logging, keeping country and area code.

    Matches the shape already used ad hoc in auth.py and the pacing alert
    service, so existing log output stays comparable.

        +14155551234  ->  +14155****
    """
    if not phone:
        return "***"
    return f"{phone[:6]}****" if len(phone) > 6 else "***"


def generate_api_key() -> str:
    """Generate a secure API key."""
    return (
        f"sk_{'live' if settings.is_production else 'test'}_{secrets.token_urlsafe(32)}"
    )


def verify_api_key(api_key: str, stored_hash: str) -> bool:
    """Verify an API key against its stored hash using constant-time comparison."""
    import hmac

    computed_hash = hashlib.sha256(api_key.encode()).hexdigest()
    return hmac.compare_digest(computed_hash, stored_hash)


def hash_api_key(api_key: str) -> str:
    """Hash an API key for storage."""
    return hashlib.sha256(api_key.encode()).hexdigest()


# =============================================================================
# JWT Token Blacklist (Redis-backed)
# =============================================================================

TOKEN_BLACKLIST_PREFIX = "token_blacklist:"

# Per-user revocation cutoff. The blacklist above is keyed by ``jti``, so it can
# only revoke tokens you are holding — it cannot answer "end every session this
# user has". Anonymising a user under GDPR, or offboarding one, needs the
# latter: setting ``is_active = False`` is only enforced by endpoints that take
# the get_current_user dependency, and most of the API authenticates from
# request.state alone, so those sessions kept working until natural expiry.
USER_REVOCATION_PREFIX = "user_revoked_at:"


def _revocation_cutoff_ttl() -> int:
    """Seconds a revocation cutoff must last: the longest token lifetime.

    A cutoff refuses every token issued before it, so it is only safe to drop
    once all of them have expired. That is the refresh-token lifetime, not the
    access-token one: with the shorter window, a refresh token from before a
    deactivation worked again after a reactivation more than 30 minutes later.
    """
    return max(
        settings.access_token_expire_minutes * 60,
        settings.refresh_token_expire_days * 24 * 3600,
    )


async def revoke_user_tokens(user_id: int) -> None:
    """Invalidate every access token issued to ``user_id`` before now.

    Stores a cutoff timestamp; :func:`is_token_blacklisted` rejects any token
    whose ``iat`` predates it, refresh tokens included. The key expires once
    every token issued before the cutoff has expired anyway (see
    :func:`_revocation_cutoff_ttl`), so the entry has nothing left to do.
    """
    key = f"{USER_REVOCATION_PREFIX}{user_id}"

    client = await get_redis_pool()
    await client.setex(
        key, _revocation_cutoff_ttl(), str(datetime.now(timezone.utc).timestamp())
    )


# Same idea for a whole tenant: deleting one must end every session in it, on
# routes that never load the user. Matched on the token's ``tenant_id`` claim.
TENANT_REVOCATION_PREFIX = "tenant_revoked_at:"


async def revoke_tenant_tokens(tenant_id: int) -> None:
    """Invalidate every access token issued for ``tenant_id`` before now."""
    client = await get_redis_pool()
    await client.setex(
        f"{TENANT_REVOCATION_PREFIX}{tenant_id}",
        _revocation_cutoff_ttl(),
        str(datetime.now(timezone.utc).timestamp()),
    )


async def blacklist_token(token: str, payload: dict[str, Any]) -> None:
    """
    Add a JWT token to the Redis blacklist.

    The entry expires when the token itself would expire, so Redis
    automatically cleans up stale entries.

    Args:
        token: The raw JWT string
        payload: Decoded token payload (must contain 'exp')
    """
    exp = payload.get("exp")
    if not exp:
        return

    ttl = int(exp - datetime.now(timezone.utc).timestamp())
    if ttl <= 0:
        return  # Already expired

    jti = payload.get("jti", token[-32:])  # Use jti if present, else token suffix
    key = f"{TOKEN_BLACKLIST_PREFIX}{jti}"

    client = await get_redis_pool()
    await client.setex(key, ttl, "1")


async def claim_token_once(token: str, payload: dict[str, Any]) -> bool:
    """Blacklist a token atomically; True only for the first caller.

    Refresh rotation used to check the blacklist and write it later, so two
    refreshes racing with one token could both pass the check and fork two
    live sessions. ``SET NX`` makes the claim and the check one step: whoever
    sets the key first rotates the token, everyone else is refused. Uses the
    same key as :func:`blacklist_token`, so a claimed token reads as revoked.
    Redis errors propagate (callers fail closed).
    """
    exp = payload.get("exp")
    if not exp:
        return False
    ttl = int(exp - datetime.now(timezone.utc).timestamp())
    if ttl <= 0:
        return False
    jti = payload.get("jti", token[-32:])
    client = await get_redis_pool()
    return bool(
        await client.set(f"{TOKEN_BLACKLIST_PREFIX}{jti}", "1", nx=True, ex=ttl)
    )


async def is_token_blacklisted(payload: dict[str, Any], token: str) -> bool:
    """
    Check whether a token has been blacklisted.

    Args:
        payload: Decoded token payload
        token: The raw JWT string

    Returns:
        True if the token is blacklisted

    Raises:
        ConnectionError: If Redis is unreachable (callers should handle gracefully)
        TimeoutError: If Redis operation times out
    """
    jti = payload.get("jti", token[-32:])
    key = f"{TOKEN_BLACKLIST_PREFIX}{jti}"

    try:
        client = await get_redis_pool()
        if await client.exists(key) == 1:
            return True

        # Per-user and per-tenant cutoffs (see revoke_user_tokens and
        # revoke_tenant_tokens). Checked here rather than at the call sites so
        # both enforcement points — TenantMiddleware and
        # app.auth.deps.get_current_user — inherit them and cannot drift apart.
        subject = payload.get("sub")
        issued_at = payload.get("iat")
        if subject is None or issued_at is None:
            return False

        keys = [f"{USER_REVOCATION_PREFIX}{subject}"]
        if payload.get("tenant_id") is not None:
            keys.append(f"{TENANT_REVOCATION_PREFIX}{payload['tenant_id']}")

        for cutoff_key in keys:
            cutoff = await client.get(cutoff_key)
            if not cutoff:
                continue
            try:
                if float(issued_at) < float(cutoff):
                    return True
            except (TypeError, ValueError):
                # Unparseable cutoff or iat: fail closed. A malformed marker
                # must not be the reason a revoked session keeps working.
                return True
        return False
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        # redis-py's own errors are not builtin ConnectionErrors; convert them
        # so every caller's "Redis unavailable -> 503" handling sees them
        # instead of a 500.
        raise ConnectionError(
            f"Redis unavailable during token blacklist check: {type(exc).__name__}"
        ) from exc


# =============================================================================
# Login Rate Limiting (Redis-backed)
# =============================================================================

LOGIN_ATTEMPT_PREFIX = "login_attempts:"
LOGIN_LOCKOUT_PREFIX = "login_lockout:"
MAX_LOGIN_ATTEMPTS = 5
LOGIN_ATTEMPT_WINDOW_SECONDS = 300  # 5 minutes
LOGIN_LOCKOUT_SECONDS = 900  # 15 minutes


async def check_login_rate_limit(email_hash: str) -> tuple[bool, int]:
    """
    Check if login attempts for this email hash are rate-limited.

    Returns:
        Tuple of (is_allowed, remaining_lockout_seconds)
    """
    client = await get_redis_pool()
    lockout_key = f"{LOGIN_LOCKOUT_PREFIX}{email_hash}"
    lockout_ttl = await client.ttl(lockout_key)
    if lockout_ttl > 0:
        return False, lockout_ttl
    return True, 0


async def record_failed_login(email_hash: str) -> int:
    """
    Record a failed login attempt. Returns the current attempt count.
    If MAX_LOGIN_ATTEMPTS is reached, sets a lockout.
    """
    client = await get_redis_pool()
    key = f"{LOGIN_ATTEMPT_PREFIX}{email_hash}"
    attempts = await client.incr(key)
    if attempts == 1:
        await client.expire(key, LOGIN_ATTEMPT_WINDOW_SECONDS)

    if attempts >= MAX_LOGIN_ATTEMPTS:
        lockout_key = f"{LOGIN_LOCKOUT_PREFIX}{email_hash}"
        await client.setex(lockout_key, LOGIN_LOCKOUT_SECONDS, "1")
        await client.delete(key)

    return attempts


async def clear_login_attempts(email_hash: str) -> None:
    """Clear failed login attempts after successful login."""
    client = await get_redis_pool()
    await client.delete(f"{LOGIN_ATTEMPT_PREFIX}{email_hash}")


# =============================================================================
# Permission Decorator
# =============================================================================


def require_permission(permission: str) -> Any:
    """
    Dependency factory that checks if the current user has the required permission.

    Args:
        permission: The permission string to check (e.g., "CAMPAIGN_APPROVE")

    Returns:
        A FastAPI dependency that validates the permission
    """
    from fastapi import Depends, HTTPException, Request

    async def permission_checker(request: Request) -> bool:
        # Get user permissions from request state (set by auth middleware)
        user_permissions = getattr(request.state, "permissions", [])
        user_role = getattr(request.state, "role", None)

        # Superadmins have all permissions
        if user_role == "superadmin":
            return True

        # Check if user has the required permission
        if permission not in user_permissions:
            raise HTTPException(
                status_code=403, detail=f"Permission denied: {permission} required"
            )

        return True

    return Depends(permission_checker)
