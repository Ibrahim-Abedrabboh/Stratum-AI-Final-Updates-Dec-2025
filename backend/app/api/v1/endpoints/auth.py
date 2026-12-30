# =============================================================================
# Stratum AI - Authentication Endpoints
# =============================================================================
"""
Authentication and authorization endpoints.
Handles login, registration, token refresh, password reset, and WhatsApp verification.
"""

import hmac
import re
import secrets
import string
from datetime import datetime, timedelta, timezone
from typing import Annotated, Optional

import redis.asyncio as redis
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field, field_validator
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import get_logger
from app.core.security import (
    blacklist_token,
    check_login_rate_limit,
    claim_token_once,
    clear_login_attempts,
    create_access_token,
    create_refresh_token,
    decode_token,
    decrypt_pii,
    encrypt_pii,
    get_password_hash,
    hash_pii_for_lookup,
    record_failed_login,
    verify_password,
)
from app.db.session import get_async_session
from app.models import AuditAction, AuditLog, User
from app.schemas import (
    APIResponse,
    LoginRequest,
    LoginResponse,
    MFALoginRequest,
    RefreshTokenRequest,
    TokenResponse,
    UserCreate,
    UserResponse,
)
from app.services.email_service import get_email_service
from app.services.mfa_service import MFAService
from app.services.whatsapp_client import (
    WhatsAppAPIError,
    WhatsAppNotConfiguredError,
    get_whatsapp_client,
    is_whatsapp_configured,
)

logger = get_logger(__name__)
router = APIRouter()

# Redis connection for OTP storage
OTP_EXPIRY_SECONDS = (
    600  # 10 minutes — tight 5min window was failing real users on prod
)
OTP_PREFIX = "whatsapp_otp:"
PASSWORD_RESET_PREFIX = "password_reset:"
PASSWORD_RESET_EXPIRY_SECONDS = 3600  # 1 hour
INVITE_TOKEN_PREFIX = "invite_token:"
INVITE_TOKEN_EXPIRY_SECONDS = 7 * 86400  # 7 days — invites outlive password resets
EMAIL_VERIFICATION_PREFIX = "email_verify:"
EMAIL_VERIFICATION_EXPIRY_SECONDS = 86400  # 24 hours
EMAIL_OTP_PREFIX = "email_otp:"
SIGNUP_VERIFY_PREFIX = "signup_verify:"

# Signup OTP abuse limits (B-059). A 6-digit code has 10^6 values, so it is
# only safe if each issued code allows a handful of guesses; sends are capped
# per recipient so the endpoint cannot be used to spam a phone or inbox (and,
# for WhatsApp, to run up per-message cost).
OTP_MAX_VERIFY_ATTEMPTS = 5
OTP_SEND_COOLDOWN_SECONDS = 60
OTP_MAX_SENDS_PER_HOUR = 5
OTP_ATTEMPTS_PREFIX = "otp_attempts:"
OTP_SEND_COOLDOWN_PREFIX = "otp_send_cooldown:"
OTP_SEND_COUNT_PREFIX = "otp_send_count:"
SIGNUP_VERIFY_EXPIRY_SECONDS = 1800  # 30 minutes


# Pydantic schemas for forgot-password / reset-password
class ForgotPasswordRequest(BaseModel):
    """Request to initiate password reset."""

    email: str = Field(..., description="Email address associated with the account")
    delivery_method: Optional[str] = Field(
        default="email",
        description="Delivery method: 'email' or 'whatsapp'",
    )
    phone_number: Optional[str] = Field(
        default=None,
        description="Phone number for WhatsApp delivery (required if delivery_method is 'whatsapp')",
    )


class ForgotPasswordResponse(BaseModel):
    """Response after requesting password reset."""

    success: bool
    message: str


class ResetPasswordRequest(BaseModel):
    """Request to reset password with token."""

    token: str = Field(..., min_length=1, description="Password reset token")
    password: str = Field(
        ..., min_length=8, description="New password (min 8 characters)"
    )


class ResetPasswordResponse(BaseModel):
    """Response after resetting password."""

    success: bool
    message: str


class AcceptInviteRequest(BaseModel):
    """Request to activate an invited user's account."""

    token: str = Field(..., min_length=1, description="Invitation token")
    full_name: str = Field(..., min_length=1, max_length=255)
    password: str = Field(..., min_length=8, max_length=128)

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        """Same complexity rules as public registration."""
        if not any(c.isupper() for c in v):
            raise ValueError("Password must contain at least one uppercase letter")
        if not any(c.islower() for c in v):
            raise ValueError("Password must contain at least one lowercase letter")
        if not any(c.isdigit() for c in v):
            raise ValueError("Password must contain at least one digit")
        return v


class AcceptInviteResponse(BaseModel):
    """Response after accepting an invitation."""

    success: bool
    message: str


class VerifyEmailRequest(BaseModel):
    """Request to verify email with token."""

    token: str = Field(..., min_length=1, description="Email verification token")


class VerifyEmailResponse(BaseModel):
    """Response after verifying email."""

    success: bool
    message: str


class ResendVerificationRequest(BaseModel):
    """Request to resend verification email."""

    email: str = Field(..., description="Email address to resend verification to")


class ResendVerificationResponse(BaseModel):
    """Response after resending verification."""

    success: bool
    message: str


# Pydantic schemas for WhatsApp OTP
class SendOTPRequest(BaseModel):
    """Request to send WhatsApp OTP."""

    phone_number: str = Field(
        ..., description="Phone number with country code (e.g., +1234567890)"
    )


class SendOTPResponse(BaseModel):
    """Response after sending OTP."""

    message: str
    expires_in: int = OTP_EXPIRY_SECONDS


class VerifyOTPRequest(BaseModel):
    """Request to verify WhatsApp OTP."""

    phone_number: str = Field(..., description="Phone number that received OTP")
    otp_code: str = Field(
        ..., min_length=6, max_length=6, description="6-digit OTP code"
    )


class VerifyOTPResponse(BaseModel):
    """Response after verifying OTP."""

    verified: bool
    verification_token: Optional[str] = None  # Token to use during registration


# Email OTP schemas
class SendEmailOTPRequest(BaseModel):
    """Request to send email OTP."""

    email: str = Field(..., description="Email address to send OTP to")


class SendEmailOTPResponse(BaseModel):
    """Response after sending email OTP."""

    message: str
    expires_in: int = OTP_EXPIRY_SECONDS


class VerifyEmailOTPRequest(BaseModel):
    """Request to verify email OTP."""

    email: str = Field(..., description="Email that received OTP")
    otp_code: str = Field(
        ..., min_length=6, max_length=6, description="6-digit OTP code"
    )


class VerifyEmailOTPResponse(BaseModel):
    """Response after verifying email OTP."""

    verified: bool
    verification_token: Optional[str] = None


# Public registration schema (auto-creates tenant with free tier)
class RegisterRequest(BaseModel):
    """Public registration request."""

    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    full_name: Optional[str] = Field(None, max_length=255)
    phone: Optional[str] = None
    company_website: Optional[str] = None
    verification_token: str = Field(
        ..., min_length=1, description="Token from email or WhatsApp verification"
    )

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        """Ensure password meets complexity requirements."""
        if not any(c.isupper() for c in v):
            raise ValueError("Password must contain at least one uppercase letter")
        if not any(c.islower() for c in v):
            raise ValueError("Password must contain at least one lowercase letter")
        if not any(c.isdigit() for c in v):
            raise ValueError("Password must contain at least one digit")
        return v


def generate_otp(length: int = 6) -> str:
    """Generate a cryptographically secure random numeric OTP code."""
    return "".join(secrets.choice(string.digits) for _ in range(length))


async def get_redis_client() -> redis.Redis:
    """Get Redis client for OTP storage."""
    return redis.from_url(settings.redis_url, decode_responses=True)


async def _enforce_otp_send_limits(redis_client: redis.Redis, recipient: str) -> None:
    """Raise 429 if this recipient is inside its cooldown or over its hourly cap.

    ``recipient`` is channel-qualified (``"whatsapp:+1555…"``, ``"email:a@b.c"``).
    The cooldown is claimed atomically with SET NX so concurrent requests cannot
    both pass it.
    """
    count_key = f"{OTP_SEND_COUNT_PREFIX}{recipient}"
    sent = await redis_client.get(count_key)
    if sent is not None and int(sent) >= OTP_MAX_SENDS_PER_HOUR:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many verification codes requested. Please try again later.",
        )

    claimed = await redis_client.set(
        f"{OTP_SEND_COOLDOWN_PREFIX}{recipient}",
        "1",
        ex=OTP_SEND_COOLDOWN_SECONDS,
        nx=True,
    )
    if not claimed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Please wait before requesting another verification code.",
        )

    count = await redis_client.incr(count_key)
    if count == 1:
        await redis_client.expire(count_key, 3600)


async def _record_failed_otp_attempt(
    redis_client: redis.Redis, recipient: str, otp_key: str
) -> bool:
    """Count a wrong code; on the last allowed attempt, invalidate the OTP.

    Returns True when the code has just been invalidated.
    """
    attempts_key = f"{OTP_ATTEMPTS_PREFIX}{recipient}"
    attempts = await redis_client.incr(attempts_key)
    if attempts == 1:
        await redis_client.expire(attempts_key, OTP_EXPIRY_SECONDS)
    if attempts >= OTP_MAX_VERIFY_ATTEMPTS:
        await redis_client.delete(otp_key, attempts_key)
        return True
    return False


@router.post("/whatsapp/send-otp", response_model=APIResponse[SendOTPResponse])
async def send_whatsapp_otp(
    request: SendOTPRequest,
    background_tasks: BackgroundTasks,
):
    """
    Send a WhatsApp OTP verification code to the specified phone number.

    The OTP is valid for 5 minutes and must be verified before registration.
    """
    # Fail fast if WhatsApp is not configured
    if not is_whatsapp_configured():
        logger.error(
            "WhatsApp OTP requested but WhatsApp credentials are not configured"
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="WhatsApp messaging is not configured. Please contact your administrator.",
        )

    # Normalize phone number: strip spaces, dashes, parentheses, dots
    phone_number = re.sub(r"[\s\-\(\)\.]+", "", request.phone_number.strip())

    # Ensure it starts with +
    if not phone_number.startswith("+"):
        phone_number = "+" + phone_number

    # Validate E.164 phone number format
    if not re.match(r"^\+[1-9]\d{1,14}$", phone_number):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid phone number format. Use E.164 format (e.g., +1234567890).",
        )

    # Generate OTP
    otp_code = generate_otp()

    # Store OTP in Redis with expiry
    try:
        redis_client = await get_redis_client()
        try:
            await _enforce_otp_send_limits(redis_client, f"whatsapp:{phone_number}")
            otp_key = f"{OTP_PREFIX}{phone_number}"
            await redis_client.setex(otp_key, OTP_EXPIRY_SECONDS, otp_code)
            # A fresh code gets a fresh set of guesses.
            await redis_client.delete(f"{OTP_ATTEMPTS_PREFIX}whatsapp:{phone_number}")
        finally:
            await redis_client.close()
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_store_otp_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate verification code",
        )

    # Send OTP via WhatsApp (in background to not block response)
    async def send_whatsapp_message() -> None:
        try:
            whatsapp_client = get_whatsapp_client()
            # Send authentication template with OTP code
            # Uses the Meta-approved "stratum_verify_code" authentication template
            # which auto-generates: "<code> is your verification code."
            await whatsapp_client.send_template_message(
                recipient_phone=phone_number.replace("+", ""),  # Remove + for API
                template_name="stratum_verify_code",  # Approved auth template
                language_code="en",
                components=[
                    {
                        "type": "body",
                        "parameters": [{"type": "text", "text": otp_code}],
                    },
                    {
                        "type": "button",
                        "sub_type": "url",
                        "index": "0",
                        "parameters": [{"type": "text", "text": otp_code}],
                    },
                ],
            )
            logger.info(f"WhatsApp OTP sent to {phone_number[:6]}***")
        except WhatsAppNotConfiguredError:
            logger.error(
                "WhatsApp credentials not configured. OTP was stored in Redis "
                "but could not be delivered. Set WHATSAPP_PHONE_NUMBER_ID and "
                "WHATSAPP_ACCESS_TOKEN in your environment."
            )
        except WhatsAppAPIError as e:
            logger.error(
                f"WhatsApp API error sending OTP to {phone_number[:6]}***: "
                f"{e.message} (code={e.error_code}, subcode={e.error_subcode})"
            )
        except (ConnectionError, TimeoutError, OSError, RedisError) as e:
            logger.error("whatsapp_otp_send_failed", error=str(e))

    background_tasks.add_task(send_whatsapp_message)

    logger.info(f"OTP generated for phone {phone_number[:6]}***")

    return APIResponse(
        success=True,
        data=SendOTPResponse(
            message="Verification code sent to your WhatsApp",
            expires_in=OTP_EXPIRY_SECONDS,
        ),
        message="OTP sent successfully",
    )


@router.post("/whatsapp/verify-otp", response_model=APIResponse[VerifyOTPResponse])
async def verify_whatsapp_otp(request: VerifyOTPRequest):
    """
    Verify the WhatsApp OTP code.

    Returns a verification token that must be included during registration.
    """
    # Normalize phone number: strip spaces, dashes, parentheses, dots
    phone_number = re.sub(r"[\s\-\(\)\.]+", "", request.phone_number.strip())

    # Ensure it starts with +
    if not phone_number.startswith("+"):
        phone_number = "+" + phone_number

    if not re.match(r"^\+[1-9]\d{1,14}$", phone_number):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid phone number format.",
        )

    try:
        redis_client = await get_redis_client()
        otp_key = f"{OTP_PREFIX}{phone_number}"
        stored_otp = await redis_client.get(otp_key)

        if not stored_otp:
            await redis_client.close()
            logger.warning(
                "whatsapp_otp_verify_miss",
                phone_prefix=phone_number[:6] + "***",
                reason="redis_key_absent",
            )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="OTP expired or not found. Please request a new code.",
            )

        if not hmac.compare_digest(str(stored_otp), str(request.otp_code)):
            invalidated = await _record_failed_otp_attempt(
                redis_client, f"whatsapp:{phone_number}", otp_key
            )
            await redis_client.close()
            logger.warning(
                "whatsapp_otp_verify_mismatch",
                phone_prefix=phone_number[:6] + "***",
                invalidated=invalidated,
            )
            if invalidated:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many incorrect codes. Please request a new code.",
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid OTP code. Please try again.",
            )

        # OTP is valid - delete it and create verification token
        await redis_client.delete(
            otp_key, f"{OTP_ATTEMPTS_PREFIX}whatsapp:{phone_number}"
        )

        # Create a verification token (valid for 30 minutes)
        verification_token = secrets.token_urlsafe(32)
        verification_key = f"phone_verified:{phone_number}"
        await redis_client.setex(
            verification_key, 1800, verification_token
        )  # 30 min expiry
        # Store for register endpoint validation
        await redis_client.setex(
            f"{SIGNUP_VERIFY_PREFIX}{verification_token}",
            SIGNUP_VERIFY_EXPIRY_SECONDS,
            f"phone:{phone_number}",
        )

        await redis_client.close()

        logger.info(f"OTP verified for phone {phone_number[:6]}***")

        return APIResponse(
            success=True,
            data=VerifyOTPResponse(
                verified=True,
                verification_token=verification_token,
            ),
            message="Phone number verified successfully",
        )

    except HTTPException:
        raise
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_verify_otp_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify code",
        )


@router.post("/email/send-otp", response_model=APIResponse[SendEmailOTPResponse])
async def send_email_otp(
    request: SendEmailOTPRequest,
    background_tasks: BackgroundTasks,
):
    """
    Send an email OTP verification code for signup.

    The OTP is valid for 5 minutes and must be verified before registration.
    """
    email = request.email.lower().strip()

    # Basic email format validation
    if not re.match(r"^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$", email):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid email format.",
        )

    # Generate OTP
    otp_code = generate_otp()

    # Store OTP in Redis with expiry
    try:
        redis_client = await get_redis_client()
        try:
            await _enforce_otp_send_limits(redis_client, f"email:{email}")
            otp_key = f"{EMAIL_OTP_PREFIX}{email}"
            await redis_client.setex(otp_key, OTP_EXPIRY_SECONDS, otp_code)
            # A fresh code gets a fresh set of guesses.
            await redis_client.delete(f"{OTP_ATTEMPTS_PREFIX}email:{email}")
        finally:
            await redis_client.close()
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_store_email_otp_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate verification code",
        )

    # Send OTP via email in background
    async def send_otp_email_bg() -> None:
        try:
            email_service = get_email_service()
            sent = email_service.send_otp_email(to_email=email, otp_code=otp_code)
            if sent:
                logger.info(f"Email OTP sent to {email[:6]}***")
            else:
                # Provider returned False (SendGrid error, SMTP auth failure, no
                # provider configured, etc.). The user will see the OTP screen
                # but no email will arrive — make this loud in logs.
                logger.error(
                    "email_otp_delivery_failed",
                    email_prefix=email[:6] + "***",
                    detail="email_service.send_otp_email returned False — check SENDGRID_API_KEY / SMTP creds",
                )
        except (ConnectionError, TimeoutError, OSError, RedisError) as e:
            logger.error("email_otp_send_failed", error=str(e))

    background_tasks.add_task(send_otp_email_bg)

    logger.info(f"Email OTP generated for {email[:6]}***")

    return APIResponse(
        success=True,
        data=SendEmailOTPResponse(
            message="Verification code sent to your email",
            expires_in=OTP_EXPIRY_SECONDS,
        ),
        message="OTP sent successfully",
    )


@router.post("/email/verify-otp", response_model=APIResponse[VerifyEmailOTPResponse])
async def verify_email_otp(request: VerifyEmailOTPRequest):
    """
    Verify the email OTP code.

    Returns a verification token that must be included during registration.
    """
    email = request.email.lower().strip()

    try:
        redis_client = await get_redis_client()
        otp_key = f"{EMAIL_OTP_PREFIX}{email}"
        stored_otp = await redis_client.get(otp_key)

        if not stored_otp:
            await redis_client.close()
            logger.warning(
                "email_otp_verify_miss",
                email_prefix=email[:6] + "***",
                reason="redis_key_absent",
            )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="OTP expired or not found. Please request a new code.",
            )

        if not hmac.compare_digest(str(stored_otp), str(request.otp_code)):
            invalidated = await _record_failed_otp_attempt(
                redis_client, f"email:{email}", otp_key
            )
            await redis_client.close()
            logger.warning(
                "email_otp_verify_mismatch",
                email_prefix=email[:6] + "***",
                invalidated=invalidated,
            )
            if invalidated:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many incorrect codes. Please request a new code.",
                )
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid OTP code. Please try again.",
            )

        # OTP is valid - delete it and create verification token
        await redis_client.delete(otp_key, f"{OTP_ATTEMPTS_PREFIX}email:{email}")

        # Create a verification token (valid for 30 minutes)
        verification_token = secrets.token_urlsafe(32)
        # Store for register endpoint validation
        await redis_client.setex(
            f"{SIGNUP_VERIFY_PREFIX}{verification_token}",
            SIGNUP_VERIFY_EXPIRY_SECONDS,
            f"email:{email}",
        )

        await redis_client.close()

        logger.info(f"Email OTP verified for {email[:6]}***")

        return APIResponse(
            success=True,
            data=VerifyEmailOTPResponse(
                verified=True,
                verification_token=verification_token,
            ),
            message="Email verified successfully",
        )

    except HTTPException:
        raise
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_verify_email_otp_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify code",
        )


async def _unique_user_by_email_hash(
    db: AsyncSession, email_hash: str
) -> Optional[User]:
    """The one non-deleted user with this email hash, read inside its tenant.

    Under row-level security the row is visible only inside its own tenant,
    so migration 069's lookup finds it first.

    An email that exists in several tenants returns None, so callers give the
    same generic answer as for an unknown email. It used to raise (a 500),
    which revealed the email exists in more than one tenant. Which account a
    reset or verification should target there is still open (B-042).
    """
    from app.db.auth_lookup import scope_to_tenant, users_by_email_hash

    matches = await users_by_email_hash(db, email_hash)
    if not matches:
        return None
    if len(matches) > 1:
        logger.warning(
            "email_in_several_tenants",
            email_hash=email_hash[:16],
            accounts=len(matches),
        )
        return None
    user_id, tenant_id = matches[0]
    await scope_to_tenant(db, tenant_id)
    return (
        await db.execute(
            select(User).where(
                User.id == user_id, User.is_deleted == False
            )  # noqa: E712
        )
    ).scalar_one_or_none()


async def _active_memberships(db: AsyncSession, user_id: int) -> list:
    """(membership, tenant) rows for a user's active memberships, default first.

    Memberships live in their own tenants, so under row-level security each
    is read inside its tenant (migration 069 lists which tenants to visit);
    the caller's tenant context is restored afterwards.
    """
    from app.db.auth_lookup import membership_tenant_ids, tenant_visit
    from app.models import Tenant as TenantModel
    from app.models import UserTenantMembership

    rows: list = []
    for membership_tenant_id in (await membership_tenant_ids(db, user_id))[:1000]:
        async with tenant_visit(db, membership_tenant_id):
            result = await db.execute(
                select(UserTenantMembership, TenantModel)
                .join(TenantModel, UserTenantMembership.tenant_id == TenantModel.id)
                .where(
                    UserTenantMembership.user_id == user_id,
                    UserTenantMembership.tenant_id == membership_tenant_id,
                    UserTenantMembership.is_active == True,  # noqa: E712
                    TenantModel.is_deleted == False,  # noqa: E712
                )
            )
            rows.extend(result.all())
    rows.sort(key=lambda r: (not r[0].is_default, r[1].name))
    return rows


async def _issue_login_tokens(request: Request, user: User, db: AsyncSession) -> dict:
    """
    Issue access/refresh tokens for a fully-authenticated user.

    Shared by password login and the MFA second-factor exchange. Updates
    last-login, writes the LOGIN audit event, and returns the response data
    (including the multi-account tenant list).
    """
    # The user row and the audit row belong to the user's tenant (RLS).
    from app.db.auth_lookup import scope_to_tenant

    await scope_to_tenant(db, user.tenant_id)
    user.last_login_at = datetime.now(timezone.utc)
    await db.commit()

    access_token = create_access_token(
        subject=user.id,
        additional_claims={
            "tenant_id": user.tenant_id,
            "role": user.role.value,
            "cms_role": user.cms_role,
            # NOTE: email intentionally excluded from JWT to prevent PII leakage
        },
    )
    refresh_token = create_refresh_token(subject=user.id, tenant_id=user.tenant_id)

    audit_log = AuditLog(
        tenant_id=user.tenant_id,
        user_id=user.id,
        action=AuditAction.LOGIN,
        resource_type="user",
        resource_id=str(user.id),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("User-Agent", "")[:500],
    )
    db.add(audit_log)
    await db.commit()

    logger.info("user_logged_in", user_id=user.id, tenant_id=user.tenant_id)

    membership_rows = await _active_memberships(db, user.id)
    available_tenants = [
        {
            "tenant_id": t.id,
            "tenant_name": t.name,
            "tenant_slug": t.slug,
            "tenant_plan": t.plan,
            "role": m.role.value if hasattr(m.role, "value") else str(m.role),
            "is_default": m.is_default,
            "is_active": m.is_active,
        }
        for m, t in membership_rows
    ]

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": 30 * 60,  # 30 minutes
        "available_tenants": available_tenants,
    }


@router.post("/login", response_model=APIResponse[LoginResponse])
async def login(
    request: Request,
    login_data: LoginRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Authenticate user and return access/refresh tokens.

    Args:
        login_data: Email and password

    Returns:
        JWT tokens for authentication
    """
    # Hash email for lookup (PII is stored encrypted)
    email_hash = hash_pii_for_lookup(login_data.email.lower())

    # Check rate limiting / account lockout
    try:
        is_allowed, lockout_remaining = await check_login_rate_limit(email_hash)
        if not is_allowed:
            logger.warning(
                "login_locked_out",
                email_hash=email_hash[:16],
                lockout_remaining=lockout_remaining,
            )
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=f"Too many failed login attempts. Try again in {lockout_remaining} seconds.",
                headers={"Retry-After": str(lockout_remaining)},
            )
    except HTTPException:
        raise
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        # Graceful degradation: allow login when Redis is unavailable.
        # Rate limiting is best-effort; password verification is the real gate.
        logger.warning("redis_unavailable_rate_limit_check", error=str(exc))

    # Find user(s) by email hash
    # Note: email_hash is unique per tenant, so the same email may exist
    # across multiple tenants. We match by password to find the correct user.
    # Under RLS each candidate row is read inside its own tenant; migration
    # 069 says which (user, tenant) pairs share this email hash.
    from app.db.auth_lookup import (
        account_in_live_tenant,
        scope_to_tenant,
        users_by_email_hash,
    )

    user = None
    for candidate_id, candidate_tenant_id in await users_by_email_hash(db, email_hash):
        await scope_to_tenant(db, candidate_tenant_id)
        candidate = (
            await db.execute(
                select(User).where(
                    User.id == candidate_id,
                    User.is_deleted == False,
                    User.is_active == True,
                    account_in_live_tenant(),
                )
            )
        ).scalar_one_or_none()
        if candidate is not None and verify_password(
            login_data.password, candidate.password_hash
        ):
            user = candidate
            break

    if not user:
        # Record failed attempt
        try:
            await record_failed_login(email_hash)
        except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
            logger.warning("redis_unavailable_record_failed_login", error=str(exc))
        logger.warning("login_failed", email_hash=email_hash[:16])
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    # Clear failed attempts on successful login
    try:
        await clear_login_attempts(email_hash)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.warning("redis_unavailable_clear_login_attempts", error=str(exc))

    # MFA gate — when the user has a verified second factor, do NOT issue
    # tokens yet. Return a short-lived challenge token that must be exchanged
    # (with a TOTP/backup code) at POST /auth/login/mfa.
    if user.totp_enabled:
        mfa_challenge = create_access_token(
            subject=user.id,
            expires_delta=timedelta(minutes=5),
            additional_claims={"type": "mfa_challenge"},
        )
        logger.info("login_mfa_required", user_id=user.id)
        return APIResponse(
            success=True,
            data={
                "mfa_required": True,
                "mfa_token": mfa_challenge,
                "token_type": "mfa_challenge",
            },
            message="MFA verification required",
        )

    data = await _issue_login_tokens(request, user, db)
    return APIResponse(success=True, data=data, message="Login successful")


@router.post("/login/mfa", response_model=APIResponse[LoginResponse])
async def login_mfa(
    request: Request,
    body: MFALoginRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Complete MFA login: exchange a challenge token + TOTP/backup code for tokens.

    The challenge token is issued by ``POST /auth/login`` when the user has MFA
    enabled. Tokens are only issued here, after the second factor is verified.
    """
    invalid_session = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Invalid or expired MFA session. Please log in again.",
    )

    payload = decode_token(body.mfa_token)
    if not payload or payload.get("type") != "mfa_challenge":
        raise invalid_session

    try:
        user_id = int(payload.get("sub"))
    except (TypeError, ValueError):
        raise invalid_session

    # Under RLS the user row is visible only inside its own tenant.
    from app.db.auth_lookup import account_in_live_tenant, scope_to_user

    await scope_to_user(db, int(user_id))
    result = await db.execute(
        select(User).where(
            User.id == user_id,
            User.is_deleted == False,
            User.is_active == True,
            account_in_live_tenant(),
        )
    )
    user = result.scalar_one_or_none()
    if not user or not user.totp_enabled:
        raise invalid_session

    service = MFAService(db)
    valid, message = await service.verify_code(user_id, body.code)
    if not valid:
        logger.warning("login_mfa_failed", user_id=user_id)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=message or "Invalid MFA code",
        )

    data = await _issue_login_tokens(request, user, db)
    logger.info("login_mfa_succeeded", user_id=user_id)
    return APIResponse(success=True, data=data, message="Login successful")


@router.post("/register", response_model=APIResponse[UserResponse])
async def register(
    request_data: RegisterRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Register a new user with verified identity.

    Requires a verification_token from email or WhatsApp OTP verification.
    Auto-creates a tenant with free tier for new signups.
    """
    from app.base_models import UserRole
    from app.core.security import encrypt_pii
    from app.models import Tenant, UserTenantMembership

    # 1. Validate verification token from Redis
    try:
        redis_client = await get_redis_client()
        verify_key = f"{SIGNUP_VERIFY_PREFIX}{request_data.verification_token}"
        verified_data = await redis_client.get(verify_key)

        if not verified_data:
            await redis_client.close()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired verification. Please verify your email or phone first.",
            )

        # Consume the token (one-time use)
        await redis_client.delete(verify_key)
        await redis_client.close()
    except HTTPException:
        raise
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_validate_signup_token_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to validate verification. Please try again.",
        )

    # 2. Check if email already exists (globally)
    email_lower = request_data.email.lower()
    email_hash = hash_pii_for_lookup(email_lower)
    # Across all tenants: under RLS this goes through migration 069's lookup.
    from app.db.auth_lookup import scope_to_tenant, users_by_email_hash

    existing = await users_by_email_hash(db, email_hash)

    if existing:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered",
        )

    # 3. Auto-create tenant with a 14-day Starter trial.
    #
    # Previous behaviour set plan="free" — but the SubscriptionTier enum
    # has no FREE value, so feature-gates silently fell through to
    # STARTER (per licensing.py:200) anyway. Making it explicit here:
    # new signups get full Starter capabilities for 14 days; after that
    # plan_expires_at fires the standard expiry → grace → restricted
    # flow already implemented in core/subscription.py.
    slug_base = re.sub(r"[^a-z0-9]+", "-", email_lower.split("@")[0]).strip("-")
    slug = f"{slug_base}-{secrets.token_hex(4)}"
    # Shorten the owner's name so the whole tenant name fits tenants.name: a
    # name at full_name's 255-character limit would otherwise overflow it.
    suffix = "'s Workspace"
    owner = (request_data.full_name or "").strip() or slug_base
    owner = owner[: Tenant.__table__.c.name.type.length - len(suffix)].rstrip()
    tenant_name = f"{owner}{suffix}"

    trial_end = datetime.now(timezone.utc) + timedelta(days=14)

    tenant = Tenant(
        name=tenant_name,
        slug=slug,
        plan="starter",
        status="active",
        billing_email=email_lower,
        trial_ends_at=trial_end,
        plan_expires_at=trial_end,
    )
    db.add(tenant)
    await db.flush()  # Get tenant.id without committing
    # The user and membership rows belong to the tenant just created here.
    await scope_to_tenant(db, tenant.id)

    # 4. Create user with encrypted PII (verified = True since they passed OTP)
    user = User(
        tenant_id=tenant.id,
        email=encrypt_pii(email_lower, tenant.id),
        email_hash=email_hash,
        password_hash=get_password_hash(request_data.password),
        full_name=(
            encrypt_pii(request_data.full_name, tenant.id)
            if request_data.full_name
            else None
        ),
        role=UserRole.ADMIN,
        is_verified=True,
    )
    db.add(user)
    await db.flush()  # Get user.id

    # 5. Create tenant membership (admin, default tenant)
    membership = UserTenantMembership(
        user_id=user.id,
        tenant_id=tenant.id,
        role=UserRole.ADMIN,
        is_default=True,
        is_active=True,
    )
    db.add(membership)

    await db.commit()

    # 6. Send welcome email in background
    user_name = request_data.full_name or ""

    async def send_welcome() -> None:
        try:
            email_service = get_email_service()
            email_service.send_welcome_email(to_email=email_lower, user_name=user_name)
        except (ConnectionError, TimeoutError, OSError, RedisError) as e:
            logger.warning("welcome_email_send_failed", error=str(e))

    background_tasks.add_task(send_welcome)

    logger.info(
        "user_registered",
        user_id=user.id,
        tenant_id=tenant.id,
        plan="starter",
        trial_ends_at=trial_end.isoformat(),
    )

    return APIResponse(
        success=True,
        data=UserResponse(
            id=user.id,
            tenant_id=tenant.id,
            email=request_data.email,  # Return original email
            full_name=request_data.full_name,
            role=user.role,
            locale=user.locale,
            timezone=user.timezone,
            is_active=user.is_active,
            is_verified=user.is_verified,
            last_login_at=user.last_login_at,
            avatar_url=user.avatar_url,
            created_at=user.created_at,
            updated_at=user.updated_at,
        ),
        message="Registration successful. 14-day Starter trial activated.",
    )


@router.post("/refresh", response_model=APIResponse[TokenResponse])
async def refresh_token(
    token_data: RefreshTokenRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Refresh access token using refresh token.

    Args:
        token_data: Refresh token

    Returns:
        New access and refresh tokens
    """
    payload = decode_token(token_data.refresh_token)

    if not payload or payload.get("type") != "refresh":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token",
        )

    # SECURITY: Check if refresh token has already been revoked (rotation)
    # Fail closed, like TenantMiddleware and get_current_user: without the
    # revocation check there is no telling whether this token was rotated or
    # its user's sessions ended, so issue nothing.
    from app.core.security import is_token_blacklisted

    try:
        revoked = await is_token_blacklisted(payload, token_data.refresh_token)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.warning(
            "redis_unavailable_during_refresh", error_type=type(exc).__name__
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to verify session. Please try again.",
        ) from exc
    if revoked:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has been revoked",
        )

    user_id = int(payload["sub"])

    # Verify user still exists and is active
    # Under RLS the user row is visible only inside its own tenant.
    from app.db.auth_lookup import account_in_live_tenant, scope_to_user

    await scope_to_user(db, int(user_id))
    result = await db.execute(
        select(User).where(
            User.id == user_id,
            User.is_deleted == False,
            User.is_active == True,
            account_in_live_tenant(),
        )
    )
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found or inactive",
        )

    # Stay in the workspace the session is in. A refresh token issued by a
    # workspace switch names that workspace (tenant_id); refreshing used to
    # issue home-workspace tokens regardless, silently moving the user back
    # home about 30 minutes after a switch. Re-check the membership the way
    # /auth/switch-tenant does; if it no longer holds, the session ends here
    # rather than quietly continuing in a different workspace.
    target_tenant_id = user.tenant_id
    target_role = user.role.value
    session_tenant = payload.get("tenant_id")
    if isinstance(session_tenant, int) and session_tenant != user.tenant_id:
        from app.db.auth_lookup import tenant_visit
        from app.models import Tenant, UserTenantMembership

        async with tenant_visit(db, session_tenant):
            membership_role = (
                await db.execute(
                    select(UserTenantMembership.role)
                    .join(Tenant, UserTenantMembership.tenant_id == Tenant.id)
                    .where(
                        UserTenantMembership.user_id == user.id,
                        UserTenantMembership.tenant_id == session_tenant,
                        UserTenantMembership.is_active == True,  # noqa: E712
                        Tenant.is_deleted == False,  # noqa: E712
                    )
                )
            ).scalar_one_or_none()
        if membership_role is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="You no longer have access to this workspace. Please sign in again.",
            )
        target_tenant_id = session_tenant
        target_role = (
            membership_role.value
            if hasattr(membership_role, "value")
            else str(membership_role)
        )

    # SECURITY: rotate by claiming the old refresh token atomically. The check
    # above and a later blacklist write let two refreshes racing with one
    # token both succeed and fork two live sessions; SET NX lets one win.
    try:
        claimed = await claim_token_once(token_data.refresh_token, payload)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.warning(
            "redis_unavailable_during_refresh", error_type=type(exc).__name__
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to verify session. Please try again.",
        ) from exc
    if not claimed:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Refresh token has been revoked",
        )

    # Create new tokens
    access_token = create_access_token(
        subject=user.id,
        additional_claims={
            "tenant_id": target_tenant_id,
            "role": target_role,
            "cms_role": user.cms_role,
        },
    )
    refresh_token = create_refresh_token(subject=user.id, tenant_id=target_tenant_id)

    return APIResponse(
        success=True,
        data=TokenResponse(
            access_token=access_token,
            refresh_token=refresh_token,
            token_type="bearer",
            expires_in=30 * 60,
        ),
        message="Token refreshed",
    )


class LogoutRequest(BaseModel):
    refresh_token: Optional[str] = Field(
        None, description="Optional refresh token to revoke"
    )


@router.post("/logout")
async def logout(
    request: Request,
    logout_data: LogoutRequest = None,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Log out the current user.

    Blacklists the current access token and optional refresh token in Redis
    so they cannot be reused.
    """
    user_id = getattr(request.state, "user_id", None)
    tenant_id = getattr(request.state, "tenant_id", None)

    # Blacklist the access token so it cannot be reused
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:]
        payload = decode_token(token)
        if payload:
            try:
                await blacklist_token(token, payload)
            except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
                logger.warning("redis_unavailable_token_blacklist", error=str(exc))
                # Token will expire naturally via JWT exp claim

    # SECURITY: Also blacklist the refresh token if provided
    if logout_data and logout_data.refresh_token:
        refresh_payload = decode_token(logout_data.refresh_token)
        if refresh_payload:
            try:
                await blacklist_token(logout_data.refresh_token, refresh_payload)
            except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
                logger.warning("redis_unavailable_refresh_blacklist", error=str(exc))

    if user_id:
        # Log logout event
        audit_log = AuditLog(
            tenant_id=tenant_id or 0,
            user_id=user_id,
            action=AuditAction.LOGOUT,
            resource_type="user",
            resource_id=str(user_id),
            ip_address=request.client.host if request.client else None,
        )
        db.add(audit_log)
        await db.commit()

        logger.info("user_logged_out", user_id=user_id)

    return APIResponse(success=True, message="Logged out successfully")


class RevokeRequest(BaseModel):
    refresh_token: str = Field(..., min_length=1, description="Refresh token to end")


@router.post("/revoke")
async def revoke_refresh_token(
    request: Request,
    revoke_data: RevokeRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    End a refresh token without needing an access token.

    The web app logs users out after 30-60 minutes idle, when the 30-minute
    access token has usually expired; ``/logout`` sits behind TenantMiddleware
    and refuses it, so the refresh token left in the browser stayed usable.
    Holding a refresh token is enough to use it, so it is enough to end it.

    Public (listed in TenantMiddleware's PUBLIC_ENDPOINTS) and rate limited
    like ``/refresh``, on its own counter so busy logins cannot block logouts. Only verified refresh tokens are revoked. Every token
    gets the same answer, so the reply says nothing about whether a token was
    valid; the only other reply is 503 when Redis cannot record the revocation.
    """
    payload = decode_token(revoke_data.refresh_token)
    if not payload or payload.get("type") != "refresh":
        return APIResponse(success=True, message="Logged out successfully")

    from app.core.security import is_token_blacklisted

    try:
        # Already dead (revoked, rotated or cut off): nothing to end and
        # nothing to audit, so replaying an old token cannot flood the trail.
        if await is_token_blacklisted(payload, revoke_data.refresh_token):
            return APIResponse(success=True, message="Logged out successfully")
        await blacklist_token(revoke_data.refresh_token, payload)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.warning(
            "redis_unavailable_refresh_revoke", error_type=type(exc).__name__
        )
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to end the session. Please try again.",
        ) from exc

    # Audit in the workspace the session was in: the token's tenant_id claim
    # (signed by us) when it has one, else the user's home tenant (tokens
    # issued before the claim existed). A user who no longer exists has
    # nothing to audit against; the token is revoked regardless.
    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        return APIResponse(success=True, message="Logged out successfully")

    from app.db.auth_lookup import scope_to_tenant, user_tenant

    home_tenant = await user_tenant(db, user_id)
    claimed_tenant = payload.get("tenant_id")
    tenant_id = (
        int(claimed_tenant)
        if home_tenant is not None and isinstance(claimed_tenant, int)
        else home_tenant
    )
    if tenant_id is not None:
        await scope_to_tenant(db, tenant_id)
        db.add(
            AuditLog(
                tenant_id=tenant_id,
                user_id=user_id,
                action=AuditAction.LOGOUT,
                # Distinct from /logout's "user" row: the web app may call both
                # (one ends the access token, this one the refresh token).
                resource_type="refresh_token",
                resource_id=str(user_id),
                ip_address=request.client.host if request.client else None,
            )
        )
        await db.commit()
        logger.info("refresh_token_revoked", user_id=user_id)

    return APIResponse(success=True, message="Logged out successfully")


# =============================================================================
# Multi-Tenant Switcher
# =============================================================================


@router.get("/tenants", response_model=APIResponse[list])
async def list_my_tenants(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
):
    """
    List all tenants the current user has access to.
    Returns tenant info with the user's role in each tenant.
    """
    from app.models import Tenant, UserTenantMembership

    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    rows = await _active_memberships(db, int(user_id))

    tenants = []
    for membership, tenant in rows:
        tenants.append(
            {
                "tenant_id": tenant.id,
                "tenant_name": tenant.name,
                "tenant_slug": tenant.slug,
                "tenant_plan": tenant.plan,
                "role": (
                    membership.role.value
                    if hasattr(membership.role, "value")
                    else str(membership.role)
                ),
                "is_default": membership.is_default,
                "is_active": membership.is_active,
            }
        )

    return APIResponse(
        success=True,
        data=tenants,
        message=f"Found {len(tenants)} tenant(s)",
    )


class SwitchTenantRequest(BaseModel):
    """Request to switch active tenant context."""

    tenant_id: int = Field(..., description="Target tenant ID to switch to")
    refresh_token: Optional[str] = Field(
        None,
        description=(
            "The session's current refresh token. Required: it is verified "
            "and ended by the switch (missing or invalid gives 401)."
        ),
    )


@router.post("/switch-tenant", response_model=APIResponse)
async def switch_tenant(
    request: Request,
    switch_data: SwitchTenantRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Switch active tenant context. Issues new JWT tokens scoped to the target tenant.
    The user must have an active membership in the target tenant.
    """
    from app.models import Tenant, UserTenantMembership

    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )

    target_tenant_id = switch_data.tenant_id
    if not target_tenant_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="tenant_id is required",
        )

    from app.db.auth_lookup import (
        account_in_live_tenant,
        scope_to_tenant,
        scope_to_user,
        tenant_visit,
    )

    # Verify user has active membership in target tenant. The membership row
    # belongs to the target tenant, so it is read inside that tenant (RLS).
    async with tenant_visit(db, int(target_tenant_id)):
        result = await db.execute(
            select(UserTenantMembership, Tenant)
            .join(Tenant, UserTenantMembership.tenant_id == Tenant.id)
            .where(
                UserTenantMembership.user_id == user_id,
                UserTenantMembership.tenant_id == target_tenant_id,
                UserTenantMembership.is_active == True,
                Tenant.is_deleted == False,
            )
        )
        row = result.first()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have access to this tenant",
        )

    membership, tenant = row

    # Get the user to access cms_role (the row lives in the user's own tenant)
    await scope_to_user(db, int(user_id))
    user_result = await db.execute(
        select(User).where(User.id == user_id, account_in_live_tenant())
    )
    user = user_result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )
    # A removed or deactivated account keeps no access: a token issued
    # before that must not be exchanged here for fresh tokens.
    if user.is_deleted or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account is no longer active",
        )

    # In the user's own tenant users.role is authoritative (it is what login
    # issues and what role changes update); elsewhere the membership role.
    role_source = user.role if tenant.id == user.tenant_id else membership.role
    target_role = (
        role_source.value if hasattr(role_source, "value") else str(role_source)
    )

    # Issue new tokens scoped to the target tenant
    # The session's refresh token is required, not optional. The switch
    # issues a fresh 7-day refresh token, so authenticating it by the access
    # token alone let a stolen access token (30 minutes) be traded for a
    # long-lived session. The token must be genuine, this user's, and still
    # live (blacklist plus the user/tenant revocation cutoffs), and it is
    # claimed once: ending it here also stops it outliving the switch (the
    # client overwrites it with the new one). Done before anything is issued;
    # if Redis cannot answer, the switch fails rather than skip the check.
    old_payload = (
        decode_token(switch_data.refresh_token) if switch_data.refresh_token else None
    )
    if (
        not old_payload
        or old_payload.get("type") != "refresh"
        or str(old_payload.get("sub")) != str(user.id)
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session could not be verified. Please sign in again.",
        )
    from app.core.security import is_token_blacklisted

    try:
        refresh_claimed = not await is_token_blacklisted(
            old_payload, switch_data.refresh_token
        ) and await claim_token_once(switch_data.refresh_token, old_payload)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.warning("redis_unavailable_switch_revoke", error_type=type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Unable to switch workspace right now. Please try again.",
        ) from exc
    if not refresh_claimed:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has ended. Please sign in again.",
        )

    # End the access token this switch was made with: it is scoped to the
    # previous workspace and would otherwise keep working for up to 30
    # minutes next to the new one. The web app pauses token refresh while a
    # switch is in flight (see beginTenantSwitch) and reloads afterwards, so
    # requests still running with it fail without signing the user out.
    # Fails closed like the refresh revocation.
    from app.middleware.tenant import bearer_token

    old_access = bearer_token(request)
    old_access_payload = decode_token(old_access) if old_access else None
    if old_access and old_access_payload and old_access_payload.get("type") == "access":
        try:
            # Claimed atomically: parallel switches with one session must not
            # each come away with new tokens.
            access_claimed = await claim_token_once(old_access, old_access_payload)
        except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
            logger.warning(
                "redis_unavailable_switch_revoke_access",
                error_type=type(exc).__name__,
            )
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Unable to switch workspace right now. Please try again.",
            ) from exc
        if not access_claimed:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session has ended. Please sign in again.",
            )

    access_token = create_access_token(
        subject=user.id,
        additional_claims={
            "tenant_id": tenant.id,
            "role": target_role,
            "cms_role": user.cms_role,
        },
    )
    refresh_token = create_refresh_token(subject=user.id, tenant_id=tenant.id)

    # Audit log the switch, recorded in the target tenant (membership verified)
    await scope_to_tenant(db, tenant.id)
    audit_log = AuditLog(
        tenant_id=tenant.id,
        user_id=user.id,
        action=AuditAction.LOGIN,
        resource_type="tenant_switch",
        resource_id=str(tenant.id),
        ip_address=request.client.host if request.client else None,
        user_agent=request.headers.get("User-Agent", "")[:500],
        new_value={"switched_from": getattr(request.state, "tenant_id", None)},
    )
    db.add(audit_log)
    await db.commit()

    logger.info(
        "tenant_switched",
        user_id=user.id,
        from_tenant=getattr(request.state, "tenant_id", None),
        to_tenant=tenant.id,
    )

    return APIResponse(
        success=True,
        data={
            "access_token": access_token,
            "refresh_token": refresh_token,
            "token_type": "bearer",
            "expires_in": 30 * 60,
            "tenant_id": tenant.id,
            "tenant_name": tenant.name,
            "role": target_role,
        },
        message=f"Switched to {tenant.name}",
    )


# =============================================================================
# Forgot Password
# =============================================================================


@router.post("/forgot-password", response_model=APIResponse[ForgotPasswordResponse])
async def forgot_password(
    request_data: ForgotPasswordRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Request a password reset link.

    Generates a secure token, stores it in Redis, and sends a reset link
    via email (or WhatsApp if requested). Always returns success to prevent
    email enumeration attacks.
    """
    email = request_data.email.lower().strip()
    email_hash = hash_pii_for_lookup(email)

    # Look up user by email hash
    user = await _unique_user_by_email_hash(db, email_hash)

    # Always return success even if user not found (prevent email enumeration)
    if not user:
        logger.info(
            "password_reset_requested_unknown_email", email_hash=email_hash[:16]
        )
        return APIResponse(
            success=True,
            data=ForgotPasswordResponse(
                success=True,
                message="If an account with that email exists, a password reset link has been sent.",
            ),
            message="Password reset requested",
        )

    # Generate secure reset token
    reset_token = secrets.token_urlsafe(48)

    # Store hashed token in Redis to prevent token theft if Redis is exposed
    try:
        import hashlib

        token_hash = hashlib.sha256(reset_token.encode()).hexdigest()
        redis_client = await get_redis_client()
        token_key = f"{PASSWORD_RESET_PREFIX}{token_hash}"
        await redis_client.setex(
            token_key,
            PASSWORD_RESET_EXPIRY_SECONDS,
            str(user.id),
        )
        await redis_client.close()
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_store_reset_token_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate reset link. Please try again.",
        )

    # Determine user's display name for the email
    user_name = ""
    if user.full_name:
        try:
            user_name = decrypt_pii(user.full_name, user.tenant_id)
        except (ValueError, TypeError, UnicodeDecodeError):
            user_name = "there"

    # Send reset link (in background to not block response)
    delivery_method = request_data.delivery_method or "email"

    if delivery_method == "whatsapp" and request_data.phone_number:
        # Send via WhatsApp
        async def send_whatsapp_reset() -> None:
            try:
                if not is_whatsapp_configured():
                    logger.warning(
                        "WhatsApp not configured for password reset delivery"
                    )
                    return
                whatsapp_client = get_whatsapp_client()
                reset_url = (
                    f"{settings.frontend_url}/reset-password?token={reset_token}"
                )
                await whatsapp_client.send_text_message(
                    recipient_phone=request_data.phone_number.replace("+", ""),
                    message=f"Your Stratum AI password reset link:\n{reset_url}\n\nThis link expires in 1 hour.",
                )
                logger.info("password_reset_whatsapp_sent", user_id=user.id)
            except (ConnectionError, TimeoutError, OSError, RedisError) as e:
                logger.error("whatsapp_reset_send_failed", error=str(e))

        background_tasks.add_task(send_whatsapp_reset)
    else:
        # Send via email (default)
        async def send_reset_email() -> None:
            try:
                email_service = get_email_service()
                email_service.send_password_reset_email(
                    to_email=email,
                    token=reset_token,
                    user_name=user_name,
                )
                logger.info("password_reset_email_sent", user_id=user.id)
            except (ConnectionError, TimeoutError, OSError, RedisError) as e:
                logger.error("reset_email_send_failed", error=str(e))

        background_tasks.add_task(send_reset_email)

    logger.info("password_reset_requested", user_id=user.id, method=delivery_method)

    return APIResponse(
        success=True,
        data=ForgotPasswordResponse(
            success=True,
            message="If an account with that email exists, a password reset link has been sent.",
        ),
        message="Password reset requested",
    )


# =============================================================================
# Reset Password
# =============================================================================


@router.post("/reset-password", response_model=APIResponse[ResetPasswordResponse])
async def reset_password(
    request_data: ResetPasswordRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Reset password using a valid reset token.

    Validates the token from Redis, updates the user's password hash,
    and invalidates the token.
    """
    token = request_data.token.strip()

    # Look up hashed token in Redis
    try:
        import hashlib

        token_hash = hashlib.sha256(token.encode()).hexdigest()
        redis_client = await get_redis_client()
        token_key = f"{PASSWORD_RESET_PREFIX}{token_hash}"
        user_id_str = await redis_client.get(token_key)

        if not user_id_str:
            await redis_client.close()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired reset token. Please request a new password reset.",
            )

        # Invalidate the token immediately (one-time use)
        await redis_client.delete(token_key)
        await redis_client.close()

    except HTTPException:
        raise
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_validate_reset_token_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to validate reset token. Please try again.",
        )

    # Find the user
    user_id = int(user_id_str)
    # Under RLS the user row is visible only inside its own tenant.
    from app.db.auth_lookup import scope_to_user

    await scope_to_user(db, int(user_id))
    result = await db.execute(
        select(User).where(
            User.id == user_id,
            User.is_deleted == False,
        )
    )
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )

    # Update password hash
    user.password_hash = get_password_hash(request_data.password)
    user.updated_at = datetime.now(timezone.utc)
    await db.commit()

    # A reset is how someone locks out whoever has their old password or a
    # stolen session, so end every token issued before it (refresh tokens
    # included). Best effort, like user removal: the password change has
    # already committed and Redis answered the token lookup a moment ago.
    from app.core.security import revoke_user_tokens

    try:
        await revoke_user_tokens(user.id)
    except (ConnectionError, TimeoutError, OSError, RedisError) as exc:
        logger.error(
            "password_reset_session_revocation_failed",
            user_id=user.id,
            error_type=type(exc).__name__,
        )

    logger.info("password_reset_completed", user_id=user.id)

    return APIResponse(
        success=True,
        data=ResetPasswordResponse(
            success=True,
            message="Password has been reset successfully. You can now log in with your new password.",
        ),
        message="Password reset successful",
    )


# =============================================================================
# Accept Invite
# =============================================================================


@router.post("/accept-invite", response_model=APIResponse[AcceptInviteResponse])
async def accept_invite(
    request_data: AcceptInviteRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Activate an invited user's account.

    Validates the invitation token (stored hashed in Redis by
    ``POST /users/invite``), sets the user's chosen password and full
    name, marks the account verified, and consumes the token.
    """
    token = request_data.token.strip()

    # Look up hashed token in Redis (same one-time-use pattern as reset)
    try:
        import hashlib

        token_hash = hashlib.sha256(token.encode()).hexdigest()
        redis_client = await get_redis_client()
        token_key = f"{INVITE_TOKEN_PREFIX}{token_hash}"
        user_id_str = await redis_client.get(token_key)

        if not user_id_str:
            await redis_client.close()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Invalid or expired invitation link. "
                    "Please ask your administrator to send a new invitation."
                ),
            )

        # Invalidate the token immediately (one-time use)
        await redis_client.delete(token_key)
        await redis_client.close()

    except HTTPException:
        raise
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_validate_invite_token_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to validate invitation. Please try again.",
        )

    # Find the invited user
    user_id = int(user_id_str)
    # Under RLS the user row is visible only inside its own tenant.
    from app.db.auth_lookup import scope_to_user

    await scope_to_user(db, int(user_id))
    result = await db.execute(
        select(User).where(
            User.id == user_id,
            User.is_deleted == False,
        )
    )
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )
    # Invitees are created active; one an admin has since deactivated must
    # not reactivate themself with a still-valid link.
    if not user.is_active or user.gdpr_anonymized_at is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This invitation is no longer valid.",
        )

    # Activate: set the chosen password + name, mark verified
    user.password_hash = get_password_hash(request_data.password)
    user.full_name = encrypt_pii(request_data.full_name.strip(), user.tenant_id)
    user.is_verified = True
    user.updated_at = datetime.now(timezone.utc)
    await db.commit()

    logger.info("invite_accepted", user_id=user.id, tenant_id=user.tenant_id)

    return APIResponse(
        success=True,
        data=AcceptInviteResponse(
            success=True,
            message="Account activated successfully. You can now sign in.",
        ),
        message="Invitation accepted",
    )


# =============================================================================
# Verify Email
# =============================================================================


@router.post("/verify-email", response_model=APIResponse[VerifyEmailResponse])
async def verify_email(
    request_data: VerifyEmailRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Verify a user's email address using the verification token.

    Validates the token from Redis and marks the user as verified.
    """
    token = request_data.token.strip()

    # Look up token in Redis
    try:
        redis_client = await get_redis_client()
        token_key = f"{EMAIL_VERIFICATION_PREFIX}{token}"
        user_id_str = await redis_client.get(token_key)

        if not user_id_str:
            await redis_client.close()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired verification token. Please request a new verification email.",
            )

        # Invalidate the token
        await redis_client.delete(token_key)
        await redis_client.close()

    except HTTPException:
        raise
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_validate_verification_token_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to verify email. Please try again.",
        )

    # Find and update user
    user_id = int(user_id_str)
    # Under RLS the user row is visible only inside its own tenant.
    from app.db.auth_lookup import scope_to_user

    await scope_to_user(db, int(user_id))
    result = await db.execute(
        select(User).where(
            User.id == user_id,
            User.is_deleted == False,
        )
    )
    user = result.scalar_one_or_none()

    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )

    if user.is_verified:
        return APIResponse(
            success=True,
            data=VerifyEmailResponse(
                success=True,
                message="Email is already verified.",
            ),
            message="Already verified",
        )

    user.is_verified = True
    user.updated_at = datetime.now(timezone.utc)
    await db.commit()

    # Send welcome email in background
    user_name = ""
    if user.full_name:
        try:
            user_name = decrypt_pii(user.full_name, user.tenant_id)
        except (ValueError, TypeError, UnicodeDecodeError):
            user_name = "there"

    try:
        # Decrypt the original email for sending the welcome message
        original_email = decrypt_pii(user.email, user.tenant_id) if user.email else None
        if original_email:
            email_service = get_email_service()
            email_service.send_welcome_email(
                to_email=original_email,
                user_name=user_name,
            )
    except (ConnectionError, TimeoutError, OSError, ValueError, TypeError) as e:
        # ValueError/TypeError: decrypt_pii raises on corrupted/legacy email
        # data — the welcome email is best-effort and verification has already
        # committed, so never let it 500 the request (#534).
        logger.warning("welcome_email_send_failed", error=str(e))

    logger.info("email_verified", user_id=user.id)

    return APIResponse(
        success=True,
        data=VerifyEmailResponse(
            success=True,
            message="Email verified successfully. Welcome to Stratum AI!",
        ),
        message="Email verified",
    )


# =============================================================================
# Resend Verification Email
# =============================================================================


@router.post(
    "/resend-verification", response_model=APIResponse[ResendVerificationResponse]
)
async def resend_verification(
    request_data: ResendVerificationRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Resend verification email to the user.

    Generates a new verification token and sends a verification email.
    Always returns success to prevent email enumeration.
    """
    email = request_data.email.lower().strip()
    email_hash = hash_pii_for_lookup(email)

    # Look up user
    user = await _unique_user_by_email_hash(db, email_hash)

    # Always return success (prevent enumeration)
    if not user:
        logger.info("resend_verification_unknown_email", email_hash=email_hash[:16])
        return APIResponse(
            success=True,
            data=ResendVerificationResponse(
                success=True,
                message="If an account with that email exists, a verification email has been sent.",
            ),
            message="Verification email requested",
        )

    if user.is_verified:
        return APIResponse(
            success=True,
            data=ResendVerificationResponse(
                success=True,
                message="Email is already verified. You can log in.",
            ),
            message="Already verified",
        )

    # Generate verification token
    verification_token = secrets.token_urlsafe(48)

    # Store in Redis
    try:
        redis_client = await get_redis_client()
        token_key = f"{EMAIL_VERIFICATION_PREFIX}{verification_token}"
        await redis_client.setex(
            token_key,
            EMAIL_VERIFICATION_EXPIRY_SECONDS,
            str(user.id),
        )
        await redis_client.close()
    except (ConnectionError, TimeoutError, OSError, RedisError) as e:
        logger.error("redis_store_verification_token_failed", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate verification email. Please try again.",
        )

    # Get display name
    user_name = ""
    if user.full_name:
        try:
            user_name = decrypt_pii(user.full_name, user.tenant_id)
        except (ValueError, TypeError, UnicodeDecodeError):
            user_name = "there"

    # Send email in background
    async def send_verification():
        try:
            email_service = get_email_service()
            email_service.send_verification_email(
                to_email=email,
                token=verification_token,
                user_name=user_name,
            )
            logger.info("verification_email_resent", user_id=user.id)
        except (ConnectionError, TimeoutError, OSError, RedisError) as e:
            logger.error("verification_email_send_failed", error=str(e))

    background_tasks.add_task(send_verification)

    logger.info("resend_verification_requested", user_id=user.id)

    return APIResponse(
        success=True,
        data=ResendVerificationResponse(
            success=True,
            message="If an account with that email exists, a verification email has been sent.",
        ),
        message="Verification email sent",
    )
