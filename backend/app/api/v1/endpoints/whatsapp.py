# =============================================================================
# Stratum AI - WhatsApp Integration Endpoints
# =============================================================================
"""
WhatsApp Business API integration endpoints.
Implements Module G: WhatsApp Messaging.
"""

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.logging import get_logger
from app.core.security import mask_phone
from app.db.session import get_async_session
from app.models import (
    WhatsAppContact,
    WhatsAppConversation,
    WhatsAppMessage,
    WhatsAppMessageStatus,
    WhatsAppOptInStatus,
    WhatsAppTemplate,
    WhatsAppTemplateCategory,
    WhatsAppTemplateStatus,
)
from app.schemas import APIResponse, PaginatedResponse
from app.services.whatsapp_client import (
    WhatsAppAPIError,
    WhatsAppClient,
    get_whatsapp_client,
)

logger = get_logger(__name__)
router = APIRouter()


# =============================================================================
# Helper Functions
# =============================================================================
def verify_webhook_signature(payload: bytes, signature: str) -> bool:
    """
    Verify the webhook signature from Meta.

    Meta sends X-Hub-Signature-256 header with HMAC SHA256 signature.
    """
    if not settings.whatsapp_app_secret:
        logger.error(
            "WhatsApp app secret not configured — rejecting webhook for security"
        )
        return False  # Reject webhooks when secret is not configured

    expected_signature = hmac.new(
        settings.whatsapp_app_secret.encode("utf-8"), payload, hashlib.sha256
    ).hexdigest()

    # Meta sends signature as "sha256=<hash>"
    if signature.startswith("sha256="):
        signature = signature[7:]

    return hmac.compare_digest(expected_signature, signature)


# =============================================================================
# Pydantic Schemas for WhatsApp
# =============================================================================
class WhatsAppContactCreate(BaseModel):
    phone_number: str = Field(..., description="Phone number in E.164 format")
    country_code: str = Field(..., max_length=5)
    display_name: Optional[str] = None
    opt_in_method: str = Field(default="web_form")


class WhatsAppContactResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    phone_number: str
    country_code: str
    display_name: Optional[str]
    is_verified: bool
    opt_in_status: str
    wa_id: Optional[str]
    profile_name: Optional[str]
    message_count: int
    last_message_at: Optional[datetime]
    created_at: datetime


class WhatsAppTemplateCreate(BaseModel):
    name: str = Field(..., max_length=100)
    language: str = Field(default="en", max_length=10)
    category: WhatsAppTemplateCategory
    header_type: Optional[str] = None
    header_content: Optional[str] = None
    body_text: str
    footer_text: Optional[str] = Field(None, max_length=60)
    header_variables: List[str] = []
    body_variables: List[str] = []
    buttons: List[dict] = []


class WhatsAppTemplateResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    language: str
    category: str
    body_text: str
    status: str
    usage_count: int
    created_at: datetime


class WhatsAppMessageSend(BaseModel):
    contact_id: int
    message_type: str = Field(..., description="template, text, image, document")
    template_name: Optional[str] = None
    template_variables: dict = {}
    content: Optional[str] = None
    media_url: Optional[str] = None
    scheduled_at: Optional[datetime] = None


class WhatsAppBroadcastRequest(BaseModel):
    contact_ids: List[int] = Field(..., description="List of contact IDs to send to")
    template_name: str = Field(..., description="Template name to use")
    template_variables: dict = Field(
        default={}, description="Variables for the template"
    )


class WhatsAppBroadcastResponse(BaseModel):
    success: bool
    total_recipients: int
    messages_queued: int
    failed_contacts: List[int]
    message: str


class WhatsAppMessageResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    contact_id: int
    direction: str
    message_type: str
    status: str
    content: Optional[str]
    template_name: Optional[str]
    sent_at: Optional[datetime]
    delivered_at: Optional[datetime]
    read_at: Optional[datetime]
    created_at: datetime


class WhatsAppConversationResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    contact_id: int
    origin_type: str
    pricing_category: Optional[str]
    started_at: datetime
    expires_at: datetime
    message_count: int
    is_active: bool


# =============================================================================
# Contact Endpoints
# =============================================================================
@router.get(
    "/contacts", response_model=APIResponse[PaginatedResponse[WhatsAppContactResponse]]
)
async def list_contacts(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    opt_in_status: Optional[WhatsAppOptInStatus] = None,
    search: Optional[str] = None,
):
    """List WhatsApp contacts with filtering and pagination."""
    tenant_id = getattr(request.state, "tenant_id", None)

    query = select(WhatsAppContact).where(
        WhatsAppContact.tenant_id == tenant_id,
        WhatsAppContact.is_active == True,
    )

    if opt_in_status:
        query = query.where(WhatsAppContact.opt_in_status == opt_in_status)
    if search:
        query = query.where(
            (WhatsAppContact.phone_number.ilike(f"%{search}%"))
            | (WhatsAppContact.display_name.ilike(f"%{search}%"))
        )

    # Count total
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar()

    # Paginate
    offset = (page - 1) * page_size
    query = (
        query.offset(offset)
        .limit(page_size)
        .order_by(WhatsAppContact.created_at.desc())
    )

    result = await db.execute(query)
    contacts = result.scalars().all()

    return APIResponse(
        success=True,
        data=PaginatedResponse(
            items=[WhatsAppContactResponse.model_validate(c) for c in contacts],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=(total + page_size - 1) // page_size,
        ),
    )


@router.post("/contacts", response_model=APIResponse[WhatsAppContactResponse])
async def create_contact(
    request: Request,
    contact_data: WhatsAppContactCreate,
    db: AsyncSession = Depends(get_async_session),
):
    """Add a new WhatsApp contact."""
    tenant_id = getattr(request.state, "tenant_id", None)
    user_id = getattr(request.state, "user_id", None)

    # Check for duplicate phone number
    existing = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.tenant_id == tenant_id,
            WhatsAppContact.phone_number == contact_data.phone_number,
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Contact with this phone number already exists",
        )

    contact = WhatsAppContact(
        tenant_id=tenant_id,
        user_id=user_id,
        phone_number=contact_data.phone_number,
        country_code=contact_data.country_code,
        display_name=contact_data.display_name,
        opt_in_method=contact_data.opt_in_method,
    )

    db.add(contact)
    await db.commit()
    await db.refresh(contact)

    logger.info(f"Created WhatsApp contact {contact.id} for tenant {tenant_id}")

    return APIResponse(
        success=True,
        data=WhatsAppContactResponse.model_validate(contact),
        message="Contact created successfully",
    )


class BulkContactCreate(BaseModel):
    """Schema for bulk contact import."""

    contacts: List[WhatsAppContactCreate]


class BulkImportResult(BaseModel):
    """Result of bulk import operation."""

    total: int
    success: int
    failed: int
    errors: List[dict] = []
    created_ids: List[int] = []


@router.post("/contacts/bulk", response_model=APIResponse[BulkImportResult])
async def bulk_import_contacts(
    request: Request,
    bulk_data: BulkContactCreate,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Bulk import WhatsApp contacts.

    Imports multiple contacts in a single request.
    Skips duplicates and returns success/failure counts.
    """
    tenant_id = getattr(request.state, "tenant_id", None)
    user_id = getattr(request.state, "user_id", None)

    success_count = 0
    failed_count = 0
    errors = []
    created_ids = []

    for idx, contact_data in enumerate(bulk_data.contacts):
        try:
            # Check for duplicate phone number
            existing = await db.execute(
                select(WhatsAppContact).where(
                    WhatsAppContact.tenant_id == tenant_id,
                    WhatsAppContact.phone_number == contact_data.phone_number,
                )
            )
            if existing.scalar_one_or_none():
                errors.append(
                    {
                        "index": idx,
                        "phone": contact_data.phone_number,
                        "error": "Duplicate phone number",
                    }
                )
                failed_count += 1
                continue

            contact = WhatsAppContact(
                tenant_id=tenant_id,
                user_id=user_id,
                phone_number=contact_data.phone_number,
                country_code=contact_data.country_code,
                display_name=contact_data.display_name,
                opt_in_method=contact_data.opt_in_method,
            )

            db.add(contact)
            await db.flush()  # Flush to get the ID without committing
            created_ids.append(contact.id)
            success_count += 1

        except (SQLAlchemyError, ValueError) as e:
            logger.warning("bulk_import_contact_failed", index=idx, error=str(e))
            errors.append(
                {"index": idx, "phone": contact_data.phone_number, "error": str(e)}
            )
            failed_count += 1

    # Commit all successful inserts
    await db.commit()

    logger.info(
        f"Bulk imported {success_count} contacts for tenant {tenant_id}, {failed_count} failed"
    )

    return APIResponse(
        success=True,
        data=BulkImportResult(
            total=len(bulk_data.contacts),
            success=success_count,
            failed=failed_count,
            errors=errors,
            created_ids=created_ids,
        ),
        message=f"Imported {success_count} contacts, {failed_count} failed",
    )


class WhatsAppContactUpdate(BaseModel):
    """Schema for updating a contact."""

    display_name: Optional[str] = None
    country_code: Optional[str] = None


@router.patch(
    "/contacts/{contact_id}", response_model=APIResponse[WhatsAppContactResponse]
)
async def update_contact(
    request: Request,
    contact_id: int,
    update_data: WhatsAppContactUpdate,
    db: AsyncSession = Depends(get_async_session),
):
    """Update a WhatsApp contact's details."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.id == contact_id,
            WhatsAppContact.tenant_id == tenant_id,
        )
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    # Update fields
    if update_data.display_name is not None:
        contact.display_name = update_data.display_name
    if update_data.country_code is not None:
        contact.country_code = update_data.country_code

    await db.commit()

    logger.info(f"Updated WhatsApp contact {contact_id}")

    return APIResponse(
        success=True,
        data=WhatsAppContactResponse.model_validate(contact),
        message="Contact updated successfully",
    )


@router.delete("/contacts/{contact_id}", response_model=APIResponse)
async def delete_contact(
    request: Request,
    contact_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Delete a WhatsApp contact (soft delete)."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.id == contact_id,
            WhatsAppContact.tenant_id == tenant_id,
        )
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    # Soft delete
    contact.is_active = False

    await db.commit()

    logger.info(f"Deleted WhatsApp contact {contact_id}")

    return APIResponse(
        success=True,
        message="Contact deleted successfully",
    )


@router.post("/contacts/{contact_id}/verify", response_model=APIResponse)
async def verify_contact(
    request: Request,
    contact_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Send verification code to contact."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.id == contact_id,
            WhatsAppContact.tenant_id == tenant_id,
        )
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    # Generate 6-digit verification code
    import secrets

    verification_code = str(secrets.randbelow(900000) + 100000)

    contact.verification_code = verification_code
    contact.verification_expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)

    await db.commit()

    # Send verification code via WhatsApp API
    try:
        whatsapp_client = get_whatsapp_client()

        # Use authentication template for verification codes
        # The template must be pre-approved by Meta as an AUTHENTICATION category
        await whatsapp_client.send_template_message(
            recipient_phone=contact.phone_number,
            template_name="verification_code",  # Pre-approved Meta template
            language_code="en",
            components=[
                {
                    "type": "body",
                    "parameters": [{"type": "text", "text": verification_code}],
                },
                {
                    "type": "button",
                    "sub_type": "url",
                    "index": "0",
                    "parameters": [{"type": "text", "text": verification_code}],
                },
            ],
        )
        logger.info(f"Verification code sent to contact {contact_id}")
    except WhatsAppAPIError as e:
        logger.error(f"Failed to send verification code: {e.message}")
        # Don't fail the request - code is stored and can be resent
    except (ConnectionError, TimeoutError, OSError) as e:
        logger.error("whatsapp_verification_send_failed", error=str(e))

    return APIResponse(
        success=True,
        message="Verification code sent",
    )


@router.post(
    "/contacts/{contact_id}/opt-in", response_model=APIResponse[WhatsAppContactResponse]
)
async def opt_in_contact(
    request: Request,
    contact_id: int,
    method: str = Query(default="web_form"),
    db: AsyncSession = Depends(get_async_session),
):
    """Opt-in a contact for WhatsApp messages."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.id == contact_id,
            WhatsAppContact.tenant_id == tenant_id,
        )
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    contact.opt_in_status = WhatsAppOptInStatus.OPTED_IN
    contact.opt_in_at = datetime.now(timezone.utc)
    contact.opt_in_method = method

    await db.commit()

    logger.info(f"Contact {contact_id} opted in via {method}")

    return APIResponse(
        success=True,
        data=WhatsAppContactResponse.model_validate(contact),
        message="Contact opted in successfully",
    )


@router.post("/contacts/{contact_id}/opt-out", response_model=APIResponse)
async def opt_out_contact(
    request: Request,
    contact_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Opt-out a contact from WhatsApp messages."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.id == contact_id,
            WhatsAppContact.tenant_id == tenant_id,
        )
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    contact.opt_in_status = WhatsAppOptInStatus.OPTED_OUT
    contact.opt_out_at = datetime.now(timezone.utc)

    await db.commit()

    logger.info(f"Contact {contact_id} opted out")

    return APIResponse(success=True, message="Contact opted out successfully")


# =============================================================================
# Template Endpoints
# =============================================================================
@router.get(
    "/templates",
    response_model=APIResponse[PaginatedResponse[WhatsAppTemplateResponse]],
)
async def list_templates(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status: Optional[WhatsAppTemplateStatus] = None,
    category: Optional[WhatsAppTemplateCategory] = None,
):
    """List WhatsApp message templates."""
    tenant_id = getattr(request.state, "tenant_id", None)

    query = select(WhatsAppTemplate).where(WhatsAppTemplate.tenant_id == tenant_id)

    if status:
        query = query.where(WhatsAppTemplate.status == status)
    if category:
        query = query.where(WhatsAppTemplate.category == category)

    # Count total
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar()

    # Paginate
    offset = (page - 1) * page_size
    query = (
        query.offset(offset)
        .limit(page_size)
        .order_by(WhatsAppTemplate.created_at.desc())
    )

    result = await db.execute(query)
    templates = result.scalars().all()

    return APIResponse(
        success=True,
        data=PaginatedResponse(
            items=[WhatsAppTemplateResponse.model_validate(t) for t in templates],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=(total + page_size - 1) // page_size,
        ),
    )


@router.post("/templates", response_model=APIResponse[WhatsAppTemplateResponse])
async def create_template(
    request: Request,
    template_data: WhatsAppTemplateCreate,
    db: AsyncSession = Depends(get_async_session),
):
    """Create a new message template (will be submitted to Meta for approval)."""
    tenant_id = getattr(request.state, "tenant_id", None)

    template = WhatsAppTemplate(
        tenant_id=tenant_id,
        name=template_data.name,
        language=template_data.language,
        category=template_data.category,
        header_type=template_data.header_type,
        header_content=template_data.header_content,
        body_text=template_data.body_text,
        footer_text=template_data.footer_text,
        header_variables=template_data.header_variables,
        body_variables=template_data.body_variables,
        buttons=template_data.buttons,
        status=WhatsAppTemplateStatus.PENDING,
    )

    db.add(template)
    await db.commit()

    # Submit to Meta Business Manager API for approval
    try:
        whatsapp_client = get_whatsapp_client()

        # Build template components for Meta API
        components = []

        # Add header if present
        if template_data.header_type and template_data.header_content:
            header_component = {
                "type": "HEADER",
                "format": template_data.header_type.upper(),
            }
            if template_data.header_type == "text":
                header_component["text"] = template_data.header_content
                if template_data.header_variables:
                    header_component["example"] = {
                        "header_text": template_data.header_variables
                    }
            components.append(header_component)

        # Add body (required)
        body_component = {
            "type": "BODY",
            "text": template_data.body_text,
        }
        if template_data.body_variables:
            body_component["example"] = {"body_text": [template_data.body_variables]}
        components.append(body_component)

        # Add footer if present
        if template_data.footer_text:
            components.append(
                {
                    "type": "FOOTER",
                    "text": template_data.footer_text,
                }
            )

        # Add buttons if present
        if template_data.buttons:
            components.append(
                {
                    "type": "BUTTONS",
                    "buttons": template_data.buttons,
                }
            )

        # Submit to Meta
        response = await whatsapp_client.create_template(
            name=template_data.name,
            category=template_data.category.value.upper(),
            language=template_data.language,
            components=components,
        )

        # Update template with Meta's ID
        template.meta_template_id = response.get("id")
        await db.commit()

        logger.info(
            f"Template {template.id} submitted to Meta, ID: {template.meta_template_id}"
        )

    except WhatsAppAPIError as e:
        # Template created locally but failed to submit to Meta
        template.status = WhatsAppTemplateStatus.REJECTED
        template.rejection_reason = e.message
        await db.commit()
        logger.error(f"Failed to submit template to Meta: {e.message}")
    except (ConnectionError, TimeoutError, OSError) as e:
        logger.error("whatsapp_template_submit_failed", error=str(e))

    await db.refresh(template)

    logger.info(f"Created WhatsApp template {template.id} for tenant {tenant_id}")

    return APIResponse(
        success=True,
        data=WhatsAppTemplateResponse.model_validate(template),
        message="Template created and submitted for approval",
    )


@router.get(
    "/templates/{template_id}", response_model=APIResponse[WhatsAppTemplateResponse]
)
async def get_template(
    request: Request,
    template_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Get a specific template by ID."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppTemplate).where(
            WhatsAppTemplate.id == template_id,
            WhatsAppTemplate.tenant_id == tenant_id,
        )
    )
    template = result.scalar_one_or_none()

    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    return APIResponse(
        success=True,
        data=WhatsAppTemplateResponse.model_validate(template),
    )


@router.delete("/templates/{template_id}", response_model=APIResponse)
async def delete_template(
    request: Request,
    template_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Delete a template."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppTemplate).where(
            WhatsAppTemplate.id == template_id,
            WhatsAppTemplate.tenant_id == tenant_id,
        )
    )
    template = result.scalar_one_or_none()

    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    # Delete the template
    await db.delete(template)
    await db.commit()

    logger.info(f"Deleted WhatsApp template {template_id} for tenant {tenant_id}")

    return APIResponse(
        success=True,
        message="Template deleted successfully",
    )


# =============================================================================
# Message Endpoints
# =============================================================================
@router.post("/messages/send", response_model=APIResponse[WhatsAppMessageResponse])
async def send_message(
    request: Request,
    message_data: WhatsAppMessageSend,
    db: AsyncSession = Depends(get_async_session),
):
    """Queue a WhatsApp message for sending."""
    tenant_id = getattr(request.state, "tenant_id", None)

    # Verify contact exists and is opted in
    contact_result = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.id == message_data.contact_id,
            WhatsAppContact.tenant_id == tenant_id,
        )
    )
    contact = contact_result.scalar_one_or_none()

    if not contact:
        raise HTTPException(status_code=404, detail="Contact not found")

    if contact.opt_in_status != WhatsAppOptInStatus.OPTED_IN:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Contact has not opted in to receive messages",
        )

    # Create message record
    message = WhatsAppMessage(
        tenant_id=tenant_id,
        contact_id=message_data.contact_id,
        message_type=message_data.message_type,
        template_name=message_data.template_name,
        template_variables=message_data.template_variables,
        content=message_data.content,
        media_url=message_data.media_url,
        scheduled_at=message_data.scheduled_at,
        status=WhatsAppMessageStatus.PENDING,
    )

    db.add(message)

    # Update contact stats
    contact.message_count += 1
    contact.last_message_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(message)

    # Queue for async sending via Celery worker
    from app.workers.tasks import send_whatsapp_message

    send_whatsapp_message.delay(
        tenant_id=tenant_id,
        message_id=message.id,
        contact_phone=contact.phone_number,
        message_type=message_data.message_type,
        template_name=message_data.template_name,
        template_variables=message_data.template_variables,
        content=message_data.content,
        media_url=message_data.media_url,
    )

    logger.info(f"Queued WhatsApp message {message.id} for contact {contact.id}")

    return APIResponse(
        success=True,
        data=WhatsAppMessageResponse.model_validate(message),
        message="Message queued for sending",
    )


@router.post(
    "/messages/broadcast", response_model=APIResponse[WhatsAppBroadcastResponse]
)
async def send_broadcast(
    request: Request,
    broadcast_data: WhatsAppBroadcastRequest,
    db: AsyncSession = Depends(get_async_session),
):
    """Send a broadcast message to multiple contacts using a template."""
    tenant_id = getattr(request.state, "tenant_id", None)

    # Verify template exists and is approved
    template_result = await db.execute(
        select(WhatsAppTemplate).where(
            WhatsAppTemplate.tenant_id == tenant_id,
            WhatsAppTemplate.name == broadcast_data.template_name,
            WhatsAppTemplate.status == WhatsAppTemplateStatus.APPROVED,
        )
    )
    template = template_result.scalar_one_or_none()

    if not template:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Template not found or not approved",
        )

    # Fetch all contacts
    contacts_result = await db.execute(
        select(WhatsAppContact).where(
            WhatsAppContact.tenant_id == tenant_id,
            WhatsAppContact.id.in_(broadcast_data.contact_ids),
        )
    )
    contacts = contacts_result.scalars().all()

    messages_queued = 0
    failed_contacts = []

    for contact in contacts:
        # Skip contacts that haven't opted in
        if contact.opt_in_status != WhatsAppOptInStatus.OPTED_IN:
            failed_contacts.append(contact.id)
            continue

        # Create message record
        message = WhatsAppMessage(
            tenant_id=tenant_id,
            contact_id=contact.id,
            message_type="template",
            template_name=broadcast_data.template_name,
            template_variables=broadcast_data.template_variables,
            status=WhatsAppMessageStatus.PENDING,
        )
        db.add(message)

        # Update contact stats
        contact.message_count += 1
        contact.last_message_at = datetime.now(timezone.utc)

        messages_queued += 1

    await db.commit()

    # Queue messages for async sending
    if messages_queued > 0:
        from app.workers.tasks import send_whatsapp_broadcast

        send_whatsapp_broadcast.delay(
            tenant_id=tenant_id,
            template_name=broadcast_data.template_name,
            template_variables=broadcast_data.template_variables,
            contact_ids=[
                c.id
                for c in contacts
                if c.opt_in_status == WhatsAppOptInStatus.OPTED_IN
            ],
        )

    # Update template usage count
    template.usage_count += messages_queued
    await db.commit()

    logger.info(
        f"Broadcast queued: {messages_queued} messages to {len(broadcast_data.contact_ids)} contacts"
    )

    return APIResponse(
        success=True,
        data=WhatsAppBroadcastResponse(
            success=True,
            total_recipients=len(broadcast_data.contact_ids),
            messages_queued=messages_queued,
            failed_contacts=failed_contacts,
            message=f"Broadcast queued: {messages_queued} messages",
        ),
        message=f"Broadcast queued successfully",
    )


@router.get(
    "/messages", response_model=APIResponse[PaginatedResponse[WhatsAppMessageResponse]]
)
async def list_messages(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    contact_id: Optional[int] = None,
    status: Optional[WhatsAppMessageStatus] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    """List WhatsApp messages with filtering."""
    tenant_id = getattr(request.state, "tenant_id", None)

    query = select(WhatsAppMessage).where(WhatsAppMessage.tenant_id == tenant_id)

    if contact_id:
        query = query.where(WhatsAppMessage.contact_id == contact_id)
    if status:
        query = query.where(WhatsAppMessage.status == status)

    # Count total
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar()

    # Paginate
    offset = (page - 1) * page_size
    query = (
        query.offset(offset)
        .limit(page_size)
        .order_by(WhatsAppMessage.created_at.desc())
    )

    result = await db.execute(query)
    messages = result.scalars().all()

    return APIResponse(
        success=True,
        data=PaginatedResponse(
            items=[WhatsAppMessageResponse.model_validate(m) for m in messages],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=(total + page_size - 1) // page_size,
        ),
    )


@router.get(
    "/messages/{message_id}", response_model=APIResponse[WhatsAppMessageResponse]
)
async def get_message(
    request: Request,
    message_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Get message details and delivery status."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(WhatsAppMessage).where(
            WhatsAppMessage.id == message_id,
            WhatsAppMessage.tenant_id == tenant_id,
        )
    )
    message = result.scalar_one_or_none()

    if not message:
        raise HTTPException(status_code=404, detail="Message not found")

    return APIResponse(
        success=True,
        data=WhatsAppMessageResponse.model_validate(message),
    )


# =============================================================================
# Webhook Endpoints
# =============================================================================
#
# Meta configures ONE url per WhatsApp app and uses it two ways: a GET carrying
# the `hub.*` handshake when you first subscribe, and a POST for every event
# afterwards. Splitting on the verb keeps one honest path instead of a
# `/webhooks/verify` that quietly carries message traffic.
#
# The POST side does three things in order — authenticate the payload, decide
# which handler owns it, run that handler — and always answers 200 for a
# well-formed request. Meta retries anything else and disables a subscription
# that keeps failing, so an unrecognised event type must not raise.


async def _handle_status_updates(db: AsyncSession, value: dict) -> int:
    """Apply delivery-status transitions to the messages they belong to.

    Naturally idempotent: a replayed webhook writes the same status and the
    same timestamp, so Meta's retries cost a write but never corrupt state.
    """
    updated = 0

    for status_update in value.get("statuses", []):
        wamid = status_update.get("id")
        new_status = status_update.get("status")
        timestamp = status_update.get("timestamp")

        if not (wamid and new_status and timestamp):
            logger.warning("whatsapp_status_incomplete", wamid=wamid)
            continue

        # The signed webhook carries no tenant; act inside the message's (RLS).
        from app.db.auth_lookup import scope_to_entity

        await scope_to_entity(db, "whatsapp_message", wamid)
        result = await db.execute(
            select(WhatsAppMessage).where(WhatsAppMessage.wamid == wamid)
        )
        message = result.scalar_one_or_none()

        if not message:
            # Status for a message we never sent, or sent before this tenant
            # existed. Not an error — log it and move on.
            logger.info("whatsapp_status_unknown_message", wamid=wamid)
            continue

        message.status = new_status
        ts = datetime.fromtimestamp(int(timestamp), tz=timezone.utc)

        if new_status == "sent":
            message.sent_at = ts
        elif new_status == "delivered":
            message.delivered_at = ts
        elif new_status == "read":
            message.read_at = ts

        history = message.status_history or []
        history.append({"status": new_status, "timestamp": ts.isoformat()})
        message.status_history = history

        await db.commit()
        updated += 1
        logger.info("whatsapp_status_updated", wamid=wamid, status=new_status)

    return updated


async def _handle_inbound_messages(db: AsyncSession, value: dict) -> int:
    """Record that a customer message arrived.

    Storing inbound messages is not implemented. Rather than drop them
    silently, log each one with its wamid so the gap is visible in the logs
    instead of looking like working machinery.
    """
    messages = value.get("messages", [])

    for message in messages:
        logger.warning(
            "whatsapp_inbound_message_unhandled",
            wamid=message.get("id"),
            # Phone numbers are PII: log only a masked form.
            from_number=mask_phone(message.get("from")),
            message_type=message.get("type"),
        )

    return len(messages)


async def _dispatch_webhook_change(db: AsyncSession, change: dict) -> None:
    """Route one `changes[]` entry to whichever handler owns it."""
    field = change.get("field")
    value = change.get("value", {})

    if field == "messages":
        # Meta packs two different things under this one field.
        await _handle_status_updates(db, value)
        await _handle_inbound_messages(db, value)
    else:
        # Template approvals, quality-rating changes, account updates. Not
        # handled yet, and a 200 is still the correct answer.
        logger.info("whatsapp_webhook_field_unhandled", field=field)


@router.post("/webhook")
async def whatsapp_webhook(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    x_hub_signature_256: Optional[str] = Header(None, alias="X-Hub-Signature-256"),
):
    """Receive WhatsApp events from Meta.

    Authenticates the payload by HMAC signature, then dispatches by field.
    """
    raw_body = await request.body()

    # Signature is mandatory. verify_webhook_signature fails closed when no
    # app secret is configured, so an unconfigured deployment rejects rather
    # than trusting whatever arrives.
    if not x_hub_signature_256:
        logger.warning("whatsapp_webhook_missing_signature", path=request.url.path)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing webhook signature header",
        )
    if not verify_webhook_signature(raw_body, x_hub_signature_256):
        logger.warning("whatsapp_webhook_invalid_signature", path=request.url.path)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid webhook signature",
        )

    body = await request.json()

    for entry in body.get("entry", []):
        for change in entry.get("changes", []):
            await _dispatch_webhook_change(db, change)

    return {"status": "received"}


@router.get("/webhook")
async def verify_webhook(
    mode: str = Query(alias="hub.mode"),
    token: str = Query(alias="hub.verify_token"),
    challenge: str = Query(alias="hub.challenge"),
):
    """Answer Meta's subscription handshake.

    Compared with hmac.compare_digest rather than `==`: the token is a shared
    secret, and an equality check on a secret leaks its prefix through timing.
    """
    expected = settings.whatsapp_verify_token or ""

    if mode == "subscribe" and hmac.compare_digest(token, expected):
        logger.info("whatsapp_webhook_verified")
        return int(challenge)

    logger.warning("whatsapp_webhook_verification_failed", mode=mode)
    raise HTTPException(status_code=403, detail="Verification failed")


# -----------------------------------------------------------------------------
# Deprecated webhook paths
# -----------------------------------------------------------------------------
# The previous structure exposed POST on both `/webhooks/status` and
# `/webhooks/verify`, plus GET on `/webhooks/verify`. Meta's configured URL
# cannot change at the same instant this deploys, so these keep answering
# until the app config points at `/webhook`. Remove them one release later.


@router.post("/webhooks/status", deprecated=True)
@router.post("/webhooks/verify", deprecated=True)
async def whatsapp_webhook_legacy(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    x_hub_signature_256: Optional[str] = Header(None, alias="X-Hub-Signature-256"),
):
    """Deprecated alias for POST /webhook."""
    logger.info("whatsapp_webhook_legacy_path", path=request.url.path)
    return await whatsapp_webhook(request, db, x_hub_signature_256)


@router.get("/webhooks/verify", deprecated=True)
async def verify_webhook_legacy(
    mode: str = Query(alias="hub.mode"),
    token: str = Query(alias="hub.verify_token"),
    challenge: str = Query(alias="hub.challenge"),
):
    """Deprecated alias for GET /webhook."""
    logger.info("whatsapp_webhook_legacy_verify_path")
    return await verify_webhook(mode, token, challenge)


# =============================================================================
# Conversation Endpoints
# =============================================================================
@router.get(
    "/conversations",
    response_model=APIResponse[PaginatedResponse[WhatsAppConversationResponse]],
)
async def list_conversations(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    contact_id: Optional[int] = None,
    active_only: bool = True,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
):
    """List WhatsApp conversations (24-hour windows)."""
    tenant_id = getattr(request.state, "tenant_id", None)

    query = select(WhatsAppConversation).where(
        WhatsAppConversation.tenant_id == tenant_id
    )

    if contact_id:
        query = query.where(WhatsAppConversation.contact_id == contact_id)
    if active_only:
        query = query.where(
            WhatsAppConversation.is_active == True,
            WhatsAppConversation.expires_at > datetime.now(timezone.utc),
        )

    # Count total
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar()

    # Paginate
    offset = (page - 1) * page_size
    query = (
        query.offset(offset)
        .limit(page_size)
        .order_by(WhatsAppConversation.started_at.desc())
    )

    result = await db.execute(query)
    conversations = result.scalars().all()

    return APIResponse(
        success=True,
        data=PaginatedResponse(
            items=[
                WhatsAppConversationResponse.model_validate(c) for c in conversations
            ],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=(total + page_size - 1) // page_size,
        ),
    )
