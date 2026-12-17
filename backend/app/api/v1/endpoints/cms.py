# =============================================================================
# Stratum AI - CMS (Content Management System) Endpoints
# =============================================================================
"""
CMS API endpoints for managing blog posts, pages, and contact submissions.

Public endpoints (no auth):
- GET /cms/posts - List published posts
- GET /cms/posts/{slug} - Get single post by slug
- GET /cms/categories - List active categories
- GET /cms/tags - List all tags
- GET /cms/pages/{slug} - Get published page by slug
- POST /cms/contact - Submit contact form

Admin endpoints (superadmin only):
- CRUD for posts, pages, categories, tags, authors
- Contact submission management
"""

import re
from datetime import UTC, datetime
from typing import Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from sqlalchemy import and_, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.permissions import require_super_admin
from app.base_models import User
from app.core.client_ip import get_client_ip
from app.core.logging import get_logger
from app.core.security import mask_email
from app.db.session import get_async_session
from app.models.cms import (
    CMSAuthor,
    CMSCategory,
    CMSContactSubmission,
    CMSPage,
    CMSPageStatus,
    CMSPost,
    CMSPostStatus,
    CMSPostVersion,
    CMSTag,
    CMSWorkflowAction,
    CMSWorkflowLog,
    cms_post_tags,
)
from app.schemas.cms import (
    AuthorCreate,
    AuthorListResponse,
    AuthorResponse,
    AuthorUpdate,
    CategoryCreate,
    CategoryListResponse,
    CategoryResponse,
    CategoryUpdate,
    CMSAssignRoleRequest,
    CMSInviteUserRequest,
    CMSUpdateRoleRequest,
    ContactListResponse,
    ContactMarkRead,
    ContactMarkResponded,
    ContactMarkSpam,
    ContactResponse,
    ContactSubmit,
    PageCreate,
    PageListResponse,
    PagePublicResponse,
    PageResponse,
    PageUpdate,
    PostCreate,
    PostListResponse,
    PostPublicListResponse,
    PostPublicResponse,
    PostResponse,
    PostUpdate,
    TagCreate,
    TagListResponse,
    TagResponse,
    TagUpdate,
)
from app.schemas.response import APIResponse

router = APIRouter(prefix="/cms", tags=["CMS"])
logger = get_logger(__name__)


# =============================================================================
# Helper Functions
# =============================================================================


def slugify(text: str) -> str:
    """Convert text to URL-friendly slug."""
    text = text.lower().strip()
    text = re.sub(r"[^\w\s-]", "", text)
    text = re.sub(r"[-\s]+", "-", text)
    return text


def calculate_reading_time(content: Optional[str]) -> Optional[int]:
    """Estimate reading time based on word count (200 wpm average)."""
    if not content:
        return None
    words = len(re.findall(r"\w+", content))
    return max(1, round(words / 200))


def count_words(content: Optional[str]) -> Optional[int]:
    """Count words in content."""
    if not content:
        return None
    return len(re.findall(r"\w+", content))


async def check_cms_permission(request: Request, permission: str) -> bool:
    """Check if the current user has a specific CMS permission."""
    cms_role_str = getattr(request.state, "cms_role", None)
    if not cms_role_str:
        # Fallback: also allow platform superadmins (they get auto-assigned cms_role in migration)
        user_role = getattr(request.state, "role", None)
        if user_role == "superadmin":
            return True
        return False
    try:
        from app.models.cms import CMSRole, has_permission

        role = CMSRole(cms_role_str)
        return has_permission(role, permission)
    except (ValueError, KeyError):
        return False


# =============================================================================
# Public Endpoints
# =============================================================================


@router.get("/posts", response_model=APIResponse[PostPublicListResponse])
async def list_published_posts(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(10, ge=1, le=50),
    category_slug: Optional[str] = None,
    tag_slug: Optional[str] = None,
    content_type: Optional[str] = None,
    search: Optional[str] = None,
    featured_only: bool = False,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PostPublicListResponse]:
    """
    List published posts (public endpoint).
    Supports filtering by category, tag, content type, and search.
    """
    conditions = [
        CMSPost.status == CMSPostStatus.PUBLISHED.value,
        CMSPost.is_deleted == False,
    ]

    # Filter by category
    if category_slug:
        category_result = await db.execute(
            select(CMSCategory.id).where(CMSCategory.slug == category_slug)
        )
        category_id = category_result.scalar_one_or_none()
        if category_id:
            conditions.append(CMSPost.category_id == category_id)

    # Filter by content type
    if content_type:
        conditions.append(CMSPost.content_type == content_type)

    # Filter by featured
    if featured_only:
        conditions.append(CMSPost.is_featured == True)

    # Search in title and excerpt
    if search:
        search_pattern = f"%{search}%"
        conditions.append(
            or_(
                CMSPost.title.ilike(search_pattern),
                CMSPost.excerpt.ilike(search_pattern),
            )
        )

    # Base query
    query = select(CMSPost).where(and_(*conditions))

    # Filter by tag (requires join)
    if tag_slug:
        tag_result = await db.execute(select(CMSTag.id).where(CMSTag.slug == tag_slug))
        tag_id = tag_result.scalar_one_or_none()
        if tag_id:
            query = query.join(cms_post_tags).where(cms_post_tags.c.tag_id == tag_id)

    # Count total
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    # Fetch with pagination
    query = (
        query.options(
            selectinload(CMSPost.category),
            selectinload(CMSPost.author),
            selectinload(CMSPost.tags),
        )
        .order_by(desc(CMSPost.published_at), desc(CMSPost.created_at))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )

    result = await db.execute(query)
    posts = result.scalars().unique().all()

    return APIResponse(
        success=True,
        data=PostPublicListResponse(
            posts=[
                PostPublicResponse(
                    id=p.id,
                    title=p.title,
                    slug=p.slug,
                    excerpt=p.excerpt,
                    content=p.content,
                    published_at=p.published_at,
                    meta_title=p.meta_title,
                    meta_description=p.meta_description,
                    og_image_url=p.og_image_url,
                    featured_image_url=p.featured_image_url,
                    featured_image_alt=p.featured_image_alt,
                    reading_time_minutes=p.reading_time_minutes,
                    view_count=p.view_count,
                    is_featured=p.is_featured,
                    content_type=p.content_type,
                    category=(
                        CategoryResponse(
                            id=p.category.id,
                            name=p.category.name,
                            slug=p.category.slug,
                            description=p.category.description,
                            color=p.category.color,
                            icon=p.category.icon,
                            display_order=p.category.display_order,
                            is_active=p.category.is_active,
                            created_at=p.category.created_at,
                            updated_at=p.category.updated_at,
                        )
                        if p.category
                        else None
                    ),
                    author=(
                        AuthorResponse(
                            id=p.author.id,
                            user_id=p.author.user_id,
                            name=p.author.name,
                            slug=p.author.slug,
                            email=p.author.email,
                            bio=p.author.bio,
                            avatar_url=p.author.avatar_url,
                            job_title=p.author.job_title,
                            company=p.author.company,
                            twitter_handle=p.author.twitter_handle,
                            linkedin_url=p.author.linkedin_url,
                            github_handle=p.author.github_handle,
                            website_url=p.author.website_url,
                            is_active=p.author.is_active,
                            created_at=p.author.created_at,
                            updated_at=p.author.updated_at,
                        )
                        if p.author
                        else None
                    ),
                    tags=[
                        TagResponse(
                            id=t.id,
                            name=t.name,
                            slug=t.slug,
                            description=t.description,
                            color=t.color,
                            usage_count=t.usage_count,
                            created_at=t.created_at,
                            updated_at=t.updated_at,
                        )
                        for t in p.tags
                    ],
                )
                for p in posts
            ],
            total=total,
            page=page,
            page_size=page_size,
        ),
    )


@router.get("/posts/{slug}", response_model=APIResponse[PostPublicResponse])
async def get_post_by_slug(
    slug: str,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PostPublicResponse]:
    """
    Get a single published post by slug (public endpoint).
    Increments view count.
    """
    result = await db.execute(
        select(CMSPost)
        .options(
            selectinload(CMSPost.category),
            selectinload(CMSPost.author),
            selectinload(CMSPost.tags),
        )
        .where(
            and_(
                CMSPost.slug == slug,
                CMSPost.status == CMSPostStatus.PUBLISHED.value,
                CMSPost.is_deleted == False,
            )
        )
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Post not found",
        )

    # Increment view count
    post.view_count += 1
    await db.commit()

    return APIResponse(
        success=True,
        data=PostPublicResponse(
            id=post.id,
            title=post.title,
            slug=post.slug,
            excerpt=post.excerpt,
            content=post.content,
            published_at=post.published_at,
            meta_title=post.meta_title,
            meta_description=post.meta_description,
            og_image_url=post.og_image_url,
            featured_image_url=post.featured_image_url,
            featured_image_alt=post.featured_image_alt,
            reading_time_minutes=post.reading_time_minutes,
            view_count=post.view_count,
            is_featured=post.is_featured,
            content_type=post.content_type,
            category=(
                CategoryResponse(
                    id=post.category.id,
                    name=post.category.name,
                    slug=post.category.slug,
                    description=post.category.description,
                    color=post.category.color,
                    icon=post.category.icon,
                    display_order=post.category.display_order,
                    is_active=post.category.is_active,
                    created_at=post.category.created_at,
                    updated_at=post.category.updated_at,
                )
                if post.category
                else None
            ),
            author=(
                AuthorResponse(
                    id=post.author.id,
                    user_id=post.author.user_id,
                    name=post.author.name,
                    slug=post.author.slug,
                    email=post.author.email,
                    bio=post.author.bio,
                    avatar_url=post.author.avatar_url,
                    job_title=post.author.job_title,
                    company=post.author.company,
                    twitter_handle=post.author.twitter_handle,
                    linkedin_url=post.author.linkedin_url,
                    github_handle=post.author.github_handle,
                    website_url=post.author.website_url,
                    is_active=post.author.is_active,
                    created_at=post.author.created_at,
                    updated_at=post.author.updated_at,
                )
                if post.author
                else None
            ),
            tags=[
                TagResponse(
                    id=t.id,
                    name=t.name,
                    slug=t.slug,
                    description=t.description,
                    color=t.color,
                    usage_count=t.usage_count,
                    created_at=t.created_at,
                    updated_at=t.updated_at,
                )
                for t in post.tags
            ],
        ),
    )


@router.get("/categories", response_model=APIResponse[CategoryListResponse])
async def list_categories(
    active_only: bool = True,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[CategoryListResponse]:
    """List categories (public endpoint)."""
    conditions = []
    if active_only:
        conditions.append(CMSCategory.is_active == True)

    query = select(CMSCategory)
    if conditions:
        query = query.where(and_(*conditions))
    query = query.order_by(CMSCategory.display_order, CMSCategory.name).limit(1000)

    result = await db.execute(query)
    categories = result.scalars().all()

    return APIResponse(
        success=True,
        data=CategoryListResponse(
            categories=[
                CategoryResponse(
                    id=c.id,
                    name=c.name,
                    slug=c.slug,
                    description=c.description,
                    color=c.color,
                    icon=c.icon,
                    display_order=c.display_order,
                    is_active=c.is_active,
                    created_at=c.created_at,
                    updated_at=c.updated_at,
                )
                for c in categories
            ],
            total=len(categories),
        ),
    )


@router.get("/tags", response_model=APIResponse[TagListResponse])
async def list_tags(
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[TagListResponse]:
    """List all tags (public endpoint)."""
    result = await db.execute(
        select(CMSTag).order_by(desc(CMSTag.usage_count), CMSTag.name).limit(1000)
    )
    tags = result.scalars().all()

    return APIResponse(
        success=True,
        data=TagListResponse(
            tags=[
                TagResponse(
                    id=t.id,
                    name=t.name,
                    slug=t.slug,
                    description=t.description,
                    color=t.color,
                    usage_count=t.usage_count,
                    created_at=t.created_at,
                    updated_at=t.updated_at,
                )
                for t in tags
            ],
            total=len(tags),
        ),
    )


@router.post(
    "/contact", response_model=APIResponse[dict], status_code=status.HTTP_201_CREATED
)
async def submit_contact_form(
    request: Request,
    body: ContactSubmit,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Submit contact form (public endpoint).
    """
    # Get IP and user agent from request.
    #
    # request.client.host was the *proxy* here: production runs behind
    # Cloudflare and the nginx edge container, so every submission recorded the
    # same internal address. get_client_ip only trusts forwarding headers when
    # the direct peer is our own infrastructure, so a caller cannot choose the
    # IP that gets stored.
    ip_address = get_client_ip(request)
    user_agent = request.headers.get("user-agent", "")[:512]

    submission = CMSContactSubmission(
        name=body.name,
        email=body.email,
        company=body.company,
        phone=body.phone,
        subject=body.subject,
        message=body.message,
        source_page=body.source_page,
        ip_address=ip_address,
        user_agent=user_agent,
    )

    db.add(submission)
    await db.commit()

    logger.info("contact_form_submitted", email=mask_email(body.email))

    return APIResponse(
        success=True,
        data={"submitted": True},
        message="Thank you for reaching out. We will review your inquiry and our team will contact you at the earliest opportunity.",
    )


@router.get("/pages/{slug}", response_model=APIResponse[PagePublicResponse])
async def get_public_page(
    slug: str,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PagePublicResponse]:
    """
    Get a published page by slug (public endpoint, no auth required).
    Returns page content and metadata for rendering on the frontend.
    """
    result = await db.execute(
        select(CMSPage).where(
            and_(
                CMSPage.slug == slug,
                CMSPage.status == CMSPageStatus.PUBLISHED.value,
                CMSPage.is_deleted == False,
            )
        )
    )
    page = result.scalar_one_or_none()

    if not page:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Page not found",
        )

    return APIResponse(
        success=True,
        data=PagePublicResponse(
            title=page.title,
            slug=page.slug,
            content=page.content,
            content_json=page.content_json,
            template=page.template,
            meta_title=page.meta_title,
            meta_description=page.meta_description,
            published_at=page.published_at,
        ),
    )


# =============================================================================
# Admin Endpoints - Posts
# =============================================================================


@router.get("/admin/posts", response_model=APIResponse[PostListResponse])
async def admin_list_posts(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    status_filter: Optional[str] = None,
    content_type: Optional[str] = None,
    search: Optional[str] = None,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PostListResponse]:
    """List all posts (admin endpoint)."""
    if not await check_cms_permission(request, "view_all_posts"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    conditions = [CMSPost.is_deleted == False]

    if status_filter:
        conditions.append(CMSPost.status == status_filter)

    if content_type:
        conditions.append(CMSPost.content_type == content_type)

    if search:
        search_pattern = f"%{search}%"
        conditions.append(
            or_(
                CMSPost.title.ilike(search_pattern),
                CMSPost.excerpt.ilike(search_pattern),
            )
        )

    # Count total
    count_query = select(func.count(CMSPost.id)).where(and_(*conditions))
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    # Fetch posts
    query = (
        select(CMSPost)
        .options(
            selectinload(CMSPost.category),
            selectinload(CMSPost.author),
            selectinload(CMSPost.tags),
        )
        .where(and_(*conditions))
        .order_by(desc(CMSPost.created_at))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )

    result = await db.execute(query)
    posts = result.scalars().unique().all()

    return APIResponse(
        success=True,
        data=PostListResponse(
            posts=[
                PostResponse(
                    id=p.id,
                    title=p.title,
                    slug=p.slug,
                    excerpt=p.excerpt,
                    content=p.content,
                    content_json=p.content_json,
                    status=p.status,
                    content_type=p.content_type,
                    published_at=p.published_at,
                    scheduled_at=p.scheduled_at,
                    meta_title=p.meta_title,
                    meta_description=p.meta_description,
                    canonical_url=p.canonical_url,
                    og_image_url=p.og_image_url,
                    featured_image_url=p.featured_image_url,
                    featured_image_alt=p.featured_image_alt,
                    reading_time_minutes=p.reading_time_minutes,
                    word_count=p.word_count,
                    view_count=p.view_count,
                    is_featured=p.is_featured,
                    allow_comments=p.allow_comments,
                    category=(
                        CategoryResponse(
                            id=p.category.id,
                            name=p.category.name,
                            slug=p.category.slug,
                            description=p.category.description,
                            color=p.category.color,
                            icon=p.category.icon,
                            display_order=p.category.display_order,
                            is_active=p.category.is_active,
                            created_at=p.category.created_at,
                            updated_at=p.category.updated_at,
                        )
                        if p.category
                        else None
                    ),
                    author=(
                        AuthorResponse(
                            id=p.author.id,
                            user_id=p.author.user_id,
                            name=p.author.name,
                            slug=p.author.slug,
                            email=p.author.email,
                            bio=p.author.bio,
                            avatar_url=p.author.avatar_url,
                            job_title=p.author.job_title,
                            company=p.author.company,
                            twitter_handle=p.author.twitter_handle,
                            linkedin_url=p.author.linkedin_url,
                            github_handle=p.author.github_handle,
                            website_url=p.author.website_url,
                            is_active=p.author.is_active,
                            created_at=p.author.created_at,
                            updated_at=p.author.updated_at,
                        )
                        if p.author
                        else None
                    ),
                    tags=[
                        TagResponse(
                            id=t.id,
                            name=t.name,
                            slug=t.slug,
                            description=t.description,
                            color=t.color,
                            usage_count=t.usage_count,
                            created_at=t.created_at,
                            updated_at=t.updated_at,
                        )
                        for t in p.tags
                    ],
                    created_at=p.created_at,
                    updated_at=p.updated_at,
                )
                for p in posts
            ],
            total=total,
            page=page,
            page_size=page_size,
        ),
    )


@router.get("/admin/posts/{post_id}", response_model=APIResponse[PostResponse])
async def admin_get_post(
    request: Request,
    post_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PostResponse]:
    """Get a single post by ID (admin endpoint)."""
    if not await check_cms_permission(request, "view_all_posts"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSPost)
        .options(
            selectinload(CMSPost.category),
            selectinload(CMSPost.author),
            selectinload(CMSPost.tags),
        )
        .where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    return APIResponse(
        success=True,
        data=PostResponse(
            id=post.id,
            title=post.title,
            slug=post.slug,
            excerpt=post.excerpt,
            content=post.content,
            content_json=post.content_json,
            status=post.status,
            content_type=post.content_type,
            published_at=post.published_at,
            scheduled_at=post.scheduled_at,
            meta_title=post.meta_title,
            meta_description=post.meta_description,
            canonical_url=post.canonical_url,
            og_image_url=post.og_image_url,
            featured_image_url=post.featured_image_url,
            featured_image_alt=post.featured_image_alt,
            reading_time_minutes=post.reading_time_minutes,
            word_count=post.word_count,
            view_count=post.view_count,
            is_featured=post.is_featured,
            allow_comments=post.allow_comments,
            category=(
                CategoryResponse(
                    id=post.category.id,
                    name=post.category.name,
                    slug=post.category.slug,
                    description=post.category.description,
                    color=post.category.color,
                    icon=post.category.icon,
                    display_order=post.category.display_order,
                    is_active=post.category.is_active,
                    created_at=post.category.created_at,
                    updated_at=post.category.updated_at,
                )
                if post.category
                else None
            ),
            author=(
                AuthorResponse(
                    id=post.author.id,
                    user_id=post.author.user_id,
                    name=post.author.name,
                    slug=post.author.slug,
                    email=post.author.email,
                    bio=post.author.bio,
                    avatar_url=post.author.avatar_url,
                    job_title=post.author.job_title,
                    company=post.author.company,
                    twitter_handle=post.author.twitter_handle,
                    linkedin_url=post.author.linkedin_url,
                    github_handle=post.author.github_handle,
                    website_url=post.author.website_url,
                    is_active=post.author.is_active,
                    created_at=post.author.created_at,
                    updated_at=post.author.updated_at,
                )
                if post.author
                else None
            ),
            tags=[
                TagResponse(
                    id=t.id,
                    name=t.name,
                    slug=t.slug,
                    description=t.description,
                    color=t.color,
                    usage_count=t.usage_count,
                    created_at=t.created_at,
                    updated_at=t.updated_at,
                )
                for t in post.tags
            ],
            created_at=post.created_at,
            updated_at=post.updated_at,
        ),
    )


@router.post(
    "/admin/posts",
    response_model=APIResponse[PostResponse],
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_post(
    request: Request,
    body: PostCreate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PostResponse]:
    """Create a new post (admin endpoint)."""
    if not await check_cms_permission(request, "create_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    # Generate slug if not provided
    slug = body.slug or slugify(body.title)

    # Check slug uniqueness
    existing = await db.execute(select(CMSPost.id).where(CMSPost.slug == slug))
    if existing.scalar_one_or_none():
        slug = f"{slug}-{datetime.now(UTC).strftime('%Y%m%d%H%M%S')}"

    # Calculate reading time and word count
    reading_time = body.reading_time_minutes or calculate_reading_time(body.content)
    word_count = count_words(body.content)

    post = CMSPost(
        title=body.title,
        slug=slug,
        excerpt=body.excerpt,
        content=body.content,
        content_json=body.content_json,
        status=body.status,
        content_type=body.content_type,
        category_id=body.category_id,
        author_id=body.author_id,
        published_at=body.published_at if body.status == "published" else None,
        scheduled_at=body.scheduled_at,
        meta_title=body.meta_title,
        meta_description=body.meta_description,
        canonical_url=body.canonical_url,
        og_image_url=body.og_image_url,
        featured_image_url=body.featured_image_url,
        featured_image_alt=body.featured_image_alt,
        reading_time_minutes=reading_time,
        word_count=word_count,
        is_featured=body.is_featured,
        allow_comments=body.allow_comments,
    )

    db.add(post)
    await db.flush()

    # Add tags
    if body.tag_ids:
        tag_result = await db.execute(select(CMSTag).where(CMSTag.id.in_(body.tag_ids)))
        tags = tag_result.scalars().all()
        # Load the (empty) tags collection before assigning — plain attribute
        # assignment on an unloaded lazy="selectin" relationship triggers a
        # sync lazy load with no greenlet context (MissingGreenlet -> 500, #534).
        await db.refresh(post, ["tags"])
        post.tags = list(tags)

        # Update tag usage counts
        for tag in tags:
            tag.usage_count += 1

    await db.commit()

    # Reload with relationships
    result = await db.execute(
        select(CMSPost)
        .options(
            selectinload(CMSPost.category),
            selectinload(CMSPost.author),
            selectinload(CMSPost.tags),
        )
        .where(CMSPost.id == post.id)
    )
    post = result.scalar_one()

    logger.info(f"Post created: {post.id} - {post.title}")

    return APIResponse(
        success=True,
        data=PostResponse(
            id=post.id,
            title=post.title,
            slug=post.slug,
            excerpt=post.excerpt,
            content=post.content,
            content_json=post.content_json,
            status=post.status,
            content_type=post.content_type,
            published_at=post.published_at,
            scheduled_at=post.scheduled_at,
            meta_title=post.meta_title,
            meta_description=post.meta_description,
            canonical_url=post.canonical_url,
            og_image_url=post.og_image_url,
            featured_image_url=post.featured_image_url,
            featured_image_alt=post.featured_image_alt,
            reading_time_minutes=post.reading_time_minutes,
            word_count=post.word_count,
            view_count=post.view_count,
            is_featured=post.is_featured,
            allow_comments=post.allow_comments,
            category=(
                CategoryResponse(
                    id=post.category.id,
                    name=post.category.name,
                    slug=post.category.slug,
                    description=post.category.description,
                    color=post.category.color,
                    icon=post.category.icon,
                    display_order=post.category.display_order,
                    is_active=post.category.is_active,
                    created_at=post.category.created_at,
                    updated_at=post.category.updated_at,
                )
                if post.category
                else None
            ),
            author=(
                AuthorResponse(
                    id=post.author.id,
                    user_id=post.author.user_id,
                    name=post.author.name,
                    slug=post.author.slug,
                    email=post.author.email,
                    bio=post.author.bio,
                    avatar_url=post.author.avatar_url,
                    job_title=post.author.job_title,
                    company=post.author.company,
                    twitter_handle=post.author.twitter_handle,
                    linkedin_url=post.author.linkedin_url,
                    github_handle=post.author.github_handle,
                    website_url=post.author.website_url,
                    is_active=post.author.is_active,
                    created_at=post.author.created_at,
                    updated_at=post.author.updated_at,
                )
                if post.author
                else None
            ),
            tags=[
                TagResponse(
                    id=t.id,
                    name=t.name,
                    slug=t.slug,
                    description=t.description,
                    color=t.color,
                    usage_count=t.usage_count,
                    created_at=t.created_at,
                    updated_at=t.updated_at,
                )
                for t in post.tags
            ],
            created_at=post.created_at,
            updated_at=post.updated_at,
        ),
    )


@router.patch("/admin/posts/{post_id}", response_model=APIResponse[PostResponse])
async def admin_update_post(
    request: Request,
    post_id: UUID,
    body: PostUpdate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PostResponse]:
    """Update a post (admin endpoint)."""
    if not await check_cms_permission(request, "edit_any_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSPost)
        .options(selectinload(CMSPost.tags))
        .where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Update fields
    if body.title is not None:
        post.title = body.title
    if body.slug is not None:
        post.slug = body.slug
    if body.excerpt is not None:
        post.excerpt = body.excerpt
    if body.content is not None:
        post.content = body.content
        post.reading_time_minutes = calculate_reading_time(body.content)
        post.word_count = count_words(body.content)
    if body.content_json is not None:
        post.content_json = body.content_json
    if body.status is not None:
        was_published = post.status == CMSPostStatus.PUBLISHED.value
        post.status = body.status
        if body.status == "published" and not was_published:
            post.published_at = datetime.now(UTC)
    if body.content_type is not None:
        post.content_type = body.content_type
    if body.category_id is not None:
        post.category_id = body.category_id
    if body.author_id is not None:
        post.author_id = body.author_id
    if body.published_at is not None:
        post.published_at = body.published_at
    if body.scheduled_at is not None:
        post.scheduled_at = body.scheduled_at
    if body.meta_title is not None:
        post.meta_title = body.meta_title
    if body.meta_description is not None:
        post.meta_description = body.meta_description
    if body.canonical_url is not None:
        post.canonical_url = body.canonical_url
    if body.og_image_url is not None:
        post.og_image_url = body.og_image_url
    if body.featured_image_url is not None:
        post.featured_image_url = body.featured_image_url
    if body.featured_image_alt is not None:
        post.featured_image_alt = body.featured_image_alt
    if body.reading_time_minutes is not None:
        post.reading_time_minutes = body.reading_time_minutes
    if body.is_featured is not None:
        post.is_featured = body.is_featured
    if body.allow_comments is not None:
        post.allow_comments = body.allow_comments

    # Update tags
    if body.tag_ids is not None:
        # Decrement old tag counts
        for tag in post.tags:
            tag.usage_count = max(0, tag.usage_count - 1)

        # Get new tags
        tag_result = await db.execute(select(CMSTag).where(CMSTag.id.in_(body.tag_ids)))
        new_tags = tag_result.scalars().all()
        post.tags = list(new_tags)

        # Increment new tag counts
        for tag in new_tags:
            tag.usage_count += 1

    await db.commit()

    # Reload with relationships
    result = await db.execute(
        select(CMSPost)
        .options(
            selectinload(CMSPost.category),
            selectinload(CMSPost.author),
            selectinload(CMSPost.tags),
        )
        .where(CMSPost.id == post.id)
    )
    post = result.scalar_one()

    return APIResponse(
        success=True,
        data=PostResponse(
            id=post.id,
            title=post.title,
            slug=post.slug,
            excerpt=post.excerpt,
            content=post.content,
            content_json=post.content_json,
            status=post.status,
            content_type=post.content_type,
            published_at=post.published_at,
            scheduled_at=post.scheduled_at,
            meta_title=post.meta_title,
            meta_description=post.meta_description,
            canonical_url=post.canonical_url,
            og_image_url=post.og_image_url,
            featured_image_url=post.featured_image_url,
            featured_image_alt=post.featured_image_alt,
            reading_time_minutes=post.reading_time_minutes,
            word_count=post.word_count,
            view_count=post.view_count,
            is_featured=post.is_featured,
            allow_comments=post.allow_comments,
            category=(
                CategoryResponse(
                    id=post.category.id,
                    name=post.category.name,
                    slug=post.category.slug,
                    description=post.category.description,
                    color=post.category.color,
                    icon=post.category.icon,
                    display_order=post.category.display_order,
                    is_active=post.category.is_active,
                    created_at=post.category.created_at,
                    updated_at=post.category.updated_at,
                )
                if post.category
                else None
            ),
            author=(
                AuthorResponse(
                    id=post.author.id,
                    user_id=post.author.user_id,
                    name=post.author.name,
                    slug=post.author.slug,
                    email=post.author.email,
                    bio=post.author.bio,
                    avatar_url=post.author.avatar_url,
                    job_title=post.author.job_title,
                    company=post.author.company,
                    twitter_handle=post.author.twitter_handle,
                    linkedin_url=post.author.linkedin_url,
                    github_handle=post.author.github_handle,
                    website_url=post.author.website_url,
                    is_active=post.author.is_active,
                    created_at=post.author.created_at,
                    updated_at=post.author.updated_at,
                )
                if post.author
                else None
            ),
            tags=[
                TagResponse(
                    id=t.id,
                    name=t.name,
                    slug=t.slug,
                    description=t.description,
                    color=t.color,
                    usage_count=t.usage_count,
                    created_at=t.created_at,
                    updated_at=t.updated_at,
                )
                for t in post.tags
            ],
            created_at=post.created_at,
            updated_at=post.updated_at,
        ),
    )


@router.delete("/admin/posts/{post_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_post(
    request: Request,
    post_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> None:
    """Soft delete a post (admin endpoint)."""
    if not await check_cms_permission(request, "delete_any_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    post.soft_delete()
    await db.commit()

    logger.info(f"Post deleted: {post_id}")


# =============================================================================
# Admin Endpoints - Categories
# =============================================================================


@router.get("/admin/categories", response_model=APIResponse[CategoryListResponse])
async def admin_list_categories(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[CategoryListResponse]:
    """List all categories (admin endpoint)."""
    if not await check_cms_permission(request, "manage_categories"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSCategory)
        .order_by(CMSCategory.display_order, CMSCategory.name)
        .limit(1000)
    )
    categories = result.scalars().all()

    return APIResponse(
        success=True,
        data=CategoryListResponse(
            categories=[
                CategoryResponse(
                    id=c.id,
                    name=c.name,
                    slug=c.slug,
                    description=c.description,
                    color=c.color,
                    icon=c.icon,
                    display_order=c.display_order,
                    is_active=c.is_active,
                    created_at=c.created_at,
                    updated_at=c.updated_at,
                )
                for c in categories
            ],
            total=len(categories),
        ),
    )


@router.post(
    "/admin/categories",
    response_model=APIResponse[CategoryResponse],
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_category(
    request: Request,
    body: CategoryCreate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[CategoryResponse]:
    """Create a category (admin endpoint)."""
    if not await check_cms_permission(request, "manage_categories"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    slug = body.slug or slugify(body.name)

    category = CMSCategory(
        name=body.name,
        slug=slug,
        description=body.description,
        color=body.color,
        icon=body.icon,
        display_order=body.display_order,
        is_active=body.is_active,
    )

    db.add(category)
    await db.commit()

    return APIResponse(
        success=True,
        data=CategoryResponse(
            id=category.id,
            name=category.name,
            slug=category.slug,
            description=category.description,
            color=category.color,
            icon=category.icon,
            display_order=category.display_order,
            is_active=category.is_active,
            created_at=category.created_at,
            updated_at=category.updated_at,
        ),
    )


@router.patch(
    "/admin/categories/{category_id}", response_model=APIResponse[CategoryResponse]
)
async def admin_update_category(
    request: Request,
    category_id: UUID,
    body: CategoryUpdate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[CategoryResponse]:
    """Update a category (admin endpoint)."""
    if not await check_cms_permission(request, "manage_categories"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(select(CMSCategory).where(CMSCategory.id == category_id))
    category = result.scalar_one_or_none()

    if not category:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Category not found"
        )

    if body.name is not None:
        category.name = body.name
    if body.slug is not None:
        category.slug = body.slug
    if body.description is not None:
        category.description = body.description
    if body.color is not None:
        category.color = body.color
    if body.icon is not None:
        category.icon = body.icon
    if body.display_order is not None:
        category.display_order = body.display_order
    if body.is_active is not None:
        category.is_active = body.is_active

    await db.commit()

    return APIResponse(
        success=True,
        data=CategoryResponse(
            id=category.id,
            name=category.name,
            slug=category.slug,
            description=category.description,
            color=category.color,
            icon=category.icon,
            display_order=category.display_order,
            is_active=category.is_active,
            created_at=category.created_at,
            updated_at=category.updated_at,
        ),
    )


@router.delete(
    "/admin/categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def admin_delete_category(
    request: Request,
    category_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> None:
    """Delete a category (admin endpoint)."""
    if not await check_cms_permission(request, "manage_categories"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(select(CMSCategory).where(CMSCategory.id == category_id))
    category = result.scalar_one_or_none()

    if not category:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Category not found"
        )

    await db.delete(category)
    await db.commit()


# =============================================================================
# Admin Endpoints - Tags
# =============================================================================


@router.get("/admin/tags", response_model=APIResponse[TagListResponse])
async def admin_list_tags(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[TagListResponse]:
    """List all tags (admin endpoint)."""
    if not await check_cms_permission(request, "manage_tags"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSTag).order_by(desc(CMSTag.usage_count), CMSTag.name).limit(1000)
    )
    tags = result.scalars().all()

    return APIResponse(
        success=True,
        data=TagListResponse(
            tags=[
                TagResponse(
                    id=t.id,
                    name=t.name,
                    slug=t.slug,
                    description=t.description,
                    color=t.color,
                    usage_count=t.usage_count,
                    created_at=t.created_at,
                    updated_at=t.updated_at,
                )
                for t in tags
            ],
            total=len(tags),
        ),
    )


@router.post(
    "/admin/tags",
    response_model=APIResponse[TagResponse],
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_tag(
    request: Request,
    body: TagCreate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[TagResponse]:
    """Create a tag (admin endpoint)."""
    if not await check_cms_permission(request, "manage_tags"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    slug = body.slug or slugify(body.name)

    tag = CMSTag(
        name=body.name,
        slug=slug,
        description=body.description,
        color=body.color,
    )

    db.add(tag)
    await db.commit()

    return APIResponse(
        success=True,
        data=TagResponse(
            id=tag.id,
            name=tag.name,
            slug=tag.slug,
            description=tag.description,
            color=tag.color,
            usage_count=tag.usage_count,
            created_at=tag.created_at,
            updated_at=tag.updated_at,
        ),
    )


@router.patch("/admin/tags/{tag_id}", response_model=APIResponse[TagResponse])
async def admin_update_tag(
    request: Request,
    tag_id: UUID,
    body: TagUpdate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[TagResponse]:
    """Update a tag (admin endpoint)."""
    if not await check_cms_permission(request, "manage_tags"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(select(CMSTag).where(CMSTag.id == tag_id))
    tag = result.scalar_one_or_none()

    if not tag:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found"
        )

    if body.name is not None:
        tag.name = body.name
    if body.slug is not None:
        tag.slug = body.slug
    if body.description is not None:
        tag.description = body.description
    if body.color is not None:
        tag.color = body.color

    await db.commit()

    return APIResponse(
        success=True,
        data=TagResponse(
            id=tag.id,
            name=tag.name,
            slug=tag.slug,
            description=tag.description,
            color=tag.color,
            usage_count=tag.usage_count,
            created_at=tag.created_at,
            updated_at=tag.updated_at,
        ),
    )


@router.delete("/admin/tags/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_tag(
    request: Request,
    tag_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> None:
    """Delete a tag (admin endpoint)."""
    if not await check_cms_permission(request, "manage_tags"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(select(CMSTag).where(CMSTag.id == tag_id))
    tag = result.scalar_one_or_none()

    if not tag:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Tag not found"
        )

    await db.delete(tag)
    await db.commit()


# =============================================================================
# Admin Endpoints - Authors
# =============================================================================


@router.get("/admin/authors", response_model=APIResponse[AuthorListResponse])
async def admin_list_authors(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[AuthorListResponse]:
    """List all authors (admin endpoint)."""
    if not await check_cms_permission(request, "manage_authors"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(select(CMSAuthor).order_by(CMSAuthor.name).limit(1000))
    authors = result.scalars().all()

    return APIResponse(
        success=True,
        data=AuthorListResponse(
            authors=[
                AuthorResponse(
                    id=a.id,
                    user_id=a.user_id,
                    name=a.name,
                    slug=a.slug,
                    email=a.email,
                    bio=a.bio,
                    avatar_url=a.avatar_url,
                    job_title=a.job_title,
                    company=a.company,
                    twitter_handle=a.twitter_handle,
                    linkedin_url=a.linkedin_url,
                    github_handle=a.github_handle,
                    website_url=a.website_url,
                    is_active=a.is_active,
                    created_at=a.created_at,
                    updated_at=a.updated_at,
                )
                for a in authors
            ],
            total=len(authors),
        ),
    )


@router.post(
    "/admin/authors",
    response_model=APIResponse[AuthorResponse],
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_author(
    request: Request,
    body: AuthorCreate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[AuthorResponse]:
    """Create an author (admin endpoint)."""
    if not await check_cms_permission(request, "manage_authors"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    slug = body.slug or slugify(body.name)

    # Check for duplicate slug
    existing = await db.execute(select(CMSAuthor).where(CMSAuthor.slug == slug))
    if existing.scalar_one_or_none():
        # Generate unique slug by appending a number
        counter = 1
        base_slug = slug
        while True:
            slug = f"{base_slug}-{counter}"
            check = await db.execute(select(CMSAuthor).where(CMSAuthor.slug == slug))
            if not check.scalar_one_or_none():
                break
            counter += 1

    author = CMSAuthor(
        user_id=body.user_id,
        name=body.name,
        slug=slug,
        email=body.email,
        bio=body.bio,
        avatar_url=body.avatar_url,
        job_title=body.job_title,
        company=body.company,
        twitter_handle=body.twitter_handle,
        linkedin_url=body.linkedin_url,
        github_handle=body.github_handle,
        website_url=body.website_url,
        is_active=body.is_active,
    )

    db.add(author)
    await db.commit()

    return APIResponse(
        success=True,
        data=AuthorResponse(
            id=author.id,
            user_id=author.user_id,
            name=author.name,
            slug=author.slug,
            email=author.email,
            bio=author.bio,
            avatar_url=author.avatar_url,
            job_title=author.job_title,
            company=author.company,
            twitter_handle=author.twitter_handle,
            linkedin_url=author.linkedin_url,
            github_handle=author.github_handle,
            website_url=author.website_url,
            is_active=author.is_active,
            created_at=author.created_at,
            updated_at=author.updated_at,
        ),
    )


@router.patch("/admin/authors/{author_id}", response_model=APIResponse[AuthorResponse])
async def admin_update_author(
    request: Request,
    author_id: UUID,
    body: AuthorUpdate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[AuthorResponse]:
    """Update an author (admin endpoint)."""
    if not await check_cms_permission(request, "manage_authors"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(select(CMSAuthor).where(CMSAuthor.id == author_id))
    author = result.scalar_one_or_none()

    if not author:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Author not found"
        )

    if body.name is not None:
        author.name = body.name
    if body.slug is not None:
        author.slug = body.slug
    if body.email is not None:
        author.email = body.email
    if body.bio is not None:
        author.bio = body.bio
    if body.avatar_url is not None:
        author.avatar_url = body.avatar_url
    if body.job_title is not None:
        author.job_title = body.job_title
    if body.company is not None:
        author.company = body.company
    if body.twitter_handle is not None:
        author.twitter_handle = body.twitter_handle
    if body.linkedin_url is not None:
        author.linkedin_url = body.linkedin_url
    if body.github_handle is not None:
        author.github_handle = body.github_handle
    if body.website_url is not None:
        author.website_url = body.website_url
    if body.user_id is not None:
        author.user_id = body.user_id
    if body.is_active is not None:
        author.is_active = body.is_active

    await db.commit()

    return APIResponse(
        success=True,
        data=AuthorResponse(
            id=author.id,
            user_id=author.user_id,
            name=author.name,
            slug=author.slug,
            email=author.email,
            bio=author.bio,
            avatar_url=author.avatar_url,
            job_title=author.job_title,
            company=author.company,
            twitter_handle=author.twitter_handle,
            linkedin_url=author.linkedin_url,
            github_handle=author.github_handle,
            website_url=author.website_url,
            is_active=author.is_active,
            created_at=author.created_at,
            updated_at=author.updated_at,
        ),
    )


@router.delete("/admin/authors/{author_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_author(
    request: Request,
    author_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> None:
    """Delete an author (admin endpoint)."""
    if not await check_cms_permission(request, "manage_authors"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(select(CMSAuthor).where(CMSAuthor.id == author_id))
    author = result.scalar_one_or_none()

    if not author:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Author not found"
        )

    await db.delete(author)
    await db.commit()


# =============================================================================
# Admin Endpoints - Pages
# =============================================================================


@router.get("/admin/pages", response_model=APIResponse[PageListResponse])
async def admin_list_pages(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PageListResponse]:
    """List all pages (admin endpoint)."""
    if not await check_cms_permission(request, "manage_pages"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSPage)
        .where(CMSPage.is_deleted == False)
        .order_by(CMSPage.navigation_order, CMSPage.title)
        .limit(1000)
    )
    pages = result.scalars().all()

    return APIResponse(
        success=True,
        data=PageListResponse(
            pages=[
                PageResponse(
                    id=p.id,
                    title=p.title,
                    slug=p.slug,
                    content=p.content,
                    content_json=p.content_json,
                    status=p.status,
                    published_at=p.published_at,
                    meta_title=p.meta_title,
                    meta_description=p.meta_description,
                    show_in_navigation=p.show_in_navigation,
                    navigation_label=p.navigation_label,
                    navigation_order=p.navigation_order,
                    template=p.template,
                    created_at=p.created_at,
                    updated_at=p.updated_at,
                )
                for p in pages
            ],
            total=len(pages),
        ),
    )


@router.post(
    "/admin/pages",
    response_model=APIResponse[PageResponse],
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_page(
    request: Request,
    body: PageCreate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PageResponse]:
    """Create a page (admin endpoint)."""
    if not await check_cms_permission(request, "manage_pages"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    slug = body.slug or slugify(body.title)

    page = CMSPage(
        title=body.title,
        slug=slug,
        content=body.content,
        content_json=body.content_json,
        status=body.status,
        published_at=datetime.now(UTC) if body.status == "published" else None,
        meta_title=body.meta_title,
        meta_description=body.meta_description,
        show_in_navigation=body.show_in_navigation,
        navigation_label=body.navigation_label,
        navigation_order=body.navigation_order,
        template=body.template,
    )

    db.add(page)
    await db.commit()

    return APIResponse(
        success=True,
        data=PageResponse(
            id=page.id,
            title=page.title,
            slug=page.slug,
            content=page.content,
            content_json=page.content_json,
            status=page.status,
            published_at=page.published_at,
            meta_title=page.meta_title,
            meta_description=page.meta_description,
            show_in_navigation=page.show_in_navigation,
            navigation_label=page.navigation_label,
            navigation_order=page.navigation_order,
            template=page.template,
            created_at=page.created_at,
            updated_at=page.updated_at,
        ),
    )


@router.patch("/admin/pages/{page_id}", response_model=APIResponse[PageResponse])
async def admin_update_page(
    request: Request,
    page_id: UUID,
    body: PageUpdate,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[PageResponse]:
    """Update a page (admin endpoint)."""
    if not await check_cms_permission(request, "manage_pages"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSPage).where(and_(CMSPage.id == page_id, CMSPage.is_deleted == False))
    )
    page = result.scalar_one_or_none()

    if not page:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Page not found"
        )

    if body.title is not None:
        page.title = body.title
    if body.slug is not None:
        page.slug = body.slug
    if body.content is not None:
        page.content = body.content
    if body.content_json is not None:
        page.content_json = body.content_json
    if body.status is not None:
        was_published = page.status == CMSPageStatus.PUBLISHED.value
        page.status = body.status
        if body.status == "published" and not was_published:
            page.published_at = datetime.now(UTC)
    if body.meta_title is not None:
        page.meta_title = body.meta_title
    if body.meta_description is not None:
        page.meta_description = body.meta_description
    if body.show_in_navigation is not None:
        page.show_in_navigation = body.show_in_navigation
    if body.navigation_label is not None:
        page.navigation_label = body.navigation_label
    if body.navigation_order is not None:
        page.navigation_order = body.navigation_order
    if body.template is not None:
        page.template = body.template

    await db.commit()

    return APIResponse(
        success=True,
        data=PageResponse(
            id=page.id,
            title=page.title,
            slug=page.slug,
            content=page.content,
            content_json=page.content_json,
            status=page.status,
            published_at=page.published_at,
            meta_title=page.meta_title,
            meta_description=page.meta_description,
            show_in_navigation=page.show_in_navigation,
            navigation_label=page.navigation_label,
            navigation_order=page.navigation_order,
            template=page.template,
            created_at=page.created_at,
            updated_at=page.updated_at,
        ),
    )


@router.delete("/admin/pages/{page_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_page(
    request: Request,
    page_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> None:
    """Soft delete a page (admin endpoint)."""
    if not await check_cms_permission(request, "manage_pages"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSPage).where(and_(CMSPage.id == page_id, CMSPage.is_deleted == False))
    )
    page = result.scalar_one_or_none()

    if not page:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Page not found"
        )

    page.soft_delete()
    await db.commit()


# =============================================================================
# Admin Endpoints - Contact Submissions
# =============================================================================


@router.get("/admin/contacts", response_model=APIResponse[ContactListResponse])
async def admin_list_contacts(
    request: Request,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    unread_only: bool = False,
    exclude_spam: bool = True,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[ContactListResponse]:
    """List contact submissions (admin endpoint)."""
    if not await check_cms_permission(request, "view_all_posts"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    conditions = []

    if unread_only:
        conditions.append(CMSContactSubmission.is_read == False)

    if exclude_spam:
        conditions.append(CMSContactSubmission.is_spam == False)

    # Count total
    count_query = select(func.count(CMSContactSubmission.id))
    if conditions:
        count_query = count_query.where(and_(*conditions))
    total_result = await db.execute(count_query)
    total = total_result.scalar() or 0

    # Fetch
    query = select(CMSContactSubmission)
    if conditions:
        query = query.where(and_(*conditions))
    query = (
        query.order_by(desc(CMSContactSubmission.created_at))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )

    result = await db.execute(query)
    contacts = result.scalars().all()

    return APIResponse(
        success=True,
        data=ContactListResponse(
            contacts=[
                ContactResponse(
                    id=c.id,
                    name=c.name,
                    email=c.email,
                    company=c.company,
                    phone=c.phone,
                    subject=c.subject,
                    message=c.message,
                    source_page=c.source_page,
                    is_read=c.is_read,
                    read_at=c.read_at,
                    is_responded=c.is_responded,
                    responded_at=c.responded_at,
                    response_notes=c.response_notes,
                    is_spam=c.is_spam,
                    created_at=c.created_at,
                )
                for c in contacts
            ],
            total=total,
            page=page,
            page_size=page_size,
        ),
    )


@router.patch(
    "/admin/contacts/{contact_id}/read", response_model=APIResponse[ContactResponse]
)
async def admin_mark_contact_read(
    request: Request,
    contact_id: UUID,
    body: ContactMarkRead,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[ContactResponse]:
    """Mark contact as read (admin endpoint)."""
    if not await check_cms_permission(request, "manage_categories"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSContactSubmission).where(CMSContactSubmission.id == contact_id)
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found"
        )

    contact.is_read = body.is_read
    if body.is_read:
        contact.read_at = datetime.now(UTC)
        contact.read_by_user_id = user_id
    else:
        contact.read_at = None
        contact.read_by_user_id = None

    await db.commit()

    return APIResponse(
        success=True,
        data=ContactResponse(
            id=contact.id,
            name=contact.name,
            email=contact.email,
            company=contact.company,
            phone=contact.phone,
            subject=contact.subject,
            message=contact.message,
            source_page=contact.source_page,
            is_read=contact.is_read,
            read_at=contact.read_at,
            is_responded=contact.is_responded,
            responded_at=contact.responded_at,
            response_notes=contact.response_notes,
            is_spam=contact.is_spam,
            created_at=contact.created_at,
        ),
    )


@router.patch(
    "/admin/contacts/{contact_id}/responded",
    response_model=APIResponse[ContactResponse],
)
async def admin_mark_contact_responded(
    request: Request,
    contact_id: UUID,
    body: ContactMarkResponded,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[ContactResponse]:
    """Mark contact as responded (admin endpoint)."""
    if not await check_cms_permission(request, "manage_categories"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSContactSubmission).where(CMSContactSubmission.id == contact_id)
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found"
        )

    contact.is_responded = body.is_responded
    if body.is_responded:
        contact.responded_at = datetime.now(UTC)
    else:
        contact.responded_at = None

    if body.response_notes is not None:
        contact.response_notes = body.response_notes

    await db.commit()

    return APIResponse(
        success=True,
        data=ContactResponse(
            id=contact.id,
            name=contact.name,
            email=contact.email,
            company=contact.company,
            phone=contact.phone,
            subject=contact.subject,
            message=contact.message,
            source_page=contact.source_page,
            is_read=contact.is_read,
            read_at=contact.read_at,
            is_responded=contact.is_responded,
            responded_at=contact.responded_at,
            response_notes=contact.response_notes,
            is_spam=contact.is_spam,
            created_at=contact.created_at,
        ),
    )


@router.patch(
    "/admin/contacts/{contact_id}/spam", response_model=APIResponse[ContactResponse]
)
async def admin_mark_contact_spam(
    request: Request,
    contact_id: UUID,
    body: ContactMarkSpam,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[ContactResponse]:
    """Mark contact as spam (admin endpoint)."""
    if not await check_cms_permission(request, "manage_categories"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    result = await db.execute(
        select(CMSContactSubmission).where(CMSContactSubmission.id == contact_id)
    )
    contact = result.scalar_one_or_none()

    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found"
        )

    contact.is_spam = body.is_spam

    await db.commit()

    return APIResponse(
        success=True,
        data=ContactResponse(
            id=contact.id,
            name=contact.name,
            email=contact.email,
            company=contact.company,
            phone=contact.phone,
            subject=contact.subject,
            message=contact.message,
            source_page=contact.source_page,
            is_read=contact.is_read,
            read_at=contact.read_at,
            is_responded=contact.is_responded,
            responded_at=contact.responded_at,
            response_notes=contact.response_notes,
            is_spam=contact.is_spam,
            created_at=contact.created_at,
        ),
    )


# =============================================================================
# 2026 Workflow Endpoints
# =============================================================================


@router.post(
    "/admin/posts/{post_id}/submit-for-review", response_model=APIResponse[dict]
)
async def submit_post_for_review(
    request: Request,
    post_id: UUID,
    reviewer_id: Optional[int] = None,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Submit a post for review (2026 Workflow).

    Transitions: DRAFT -> IN_REVIEW
    Allowed roles: Author, Contributor (with Author+ upgrade), Editor, Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "submit_for_review"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Check if post can be submitted (must be DRAFT or CHANGES_REQUESTED)
    allowed_states = [CMSPostStatus.DRAFT.value, CMSPostStatus.CHANGES_REQUESTED.value]
    if post.status not in allowed_states:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Post cannot be submitted for review from status: {post.status}",
        )

    # Store previous status for audit
    previous_status = post.status

    # Update post
    post.status = CMSPostStatus.IN_REVIEW.value
    post.submitted_at = datetime.now(UTC)
    post.submitted_by_id = user_id
    if reviewer_id:
        post.assigned_reviewer_id = reviewer_id

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.SUBMITTED_FOR_REVIEW.value,
        from_status=previous_status,
        to_status=CMSPostStatus.IN_REVIEW.value,
        performed_by_id=user_id,
        comment="Submitted for review"
        + (f" (assigned to reviewer {reviewer_id})" if reviewer_id else ""),
        version_number=post.version,
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} submitted for review by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
            "submitted_at": post.submitted_at.isoformat(),
            "assigned_reviewer_id": post.assigned_reviewer_id,
        },
        message="Post submitted for review successfully",
    )


@router.post("/admin/posts/{post_id}/approve", response_model=APIResponse[dict])
async def approve_post(
    request: Request,
    post_id: UUID,
    notes: Optional[str] = None,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Approve a post (2026 Workflow).

    Transitions: IN_REVIEW -> APPROVED
    Allowed roles: Reviewer, Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "approve_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Check if post can be approved
    if post.status != CMSPostStatus.IN_REVIEW.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Post cannot be approved from status: {post.status}",
        )

    previous_status = post.status

    # Update post
    post.status = CMSPostStatus.APPROVED.value
    post.approved_at = datetime.now(UTC)
    post.approved_by_id = user_id
    post.reviewed_at = datetime.now(UTC)
    post.reviewed_by_id = user_id
    if notes:
        post.review_notes = notes

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.APPROVED.value,
        from_status=previous_status,
        to_status=CMSPostStatus.APPROVED.value,
        performed_by_id=user_id,
        comment=notes or "Post approved",
        version_number=post.version,
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} approved by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
            "approved_at": post.approved_at.isoformat(),
            "approved_by_id": post.approved_by_id,
        },
        message="Post approved successfully",
    )


@router.post("/admin/posts/{post_id}/reject", response_model=APIResponse[dict])
async def reject_post(
    request: Request,
    post_id: UUID,
    reason: str = Query(..., min_length=10, description="Rejection reason (required)"),
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Reject a post (2026 Workflow).

    Transitions: IN_REVIEW -> REJECTED
    Allowed roles: Reviewer, Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "reject_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    if post.status != CMSPostStatus.IN_REVIEW.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Post cannot be rejected from status: {post.status}",
        )

    previous_status = post.status

    # Update post
    post.status = CMSPostStatus.REJECTED.value
    post.rejected_at = datetime.now(UTC)
    post.rejected_by_id = user_id
    post.rejection_reason = reason
    post.reviewed_at = datetime.now(UTC)
    post.reviewed_by_id = user_id

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.REJECTED.value,
        from_status=previous_status,
        to_status=CMSPostStatus.REJECTED.value,
        performed_by_id=user_id,
        comment=reason,
        version_number=post.version,
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} rejected by user {user_id}: {reason}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
            "rejected_at": post.rejected_at.isoformat(),
            "rejection_reason": post.rejection_reason,
        },
        message="Post rejected",
    )


@router.post("/admin/posts/{post_id}/request-changes", response_model=APIResponse[dict])
async def request_post_changes(
    request: Request,
    post_id: UUID,
    notes: str = Query(
        ..., min_length=10, description="Change request notes (required)"
    ),
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Request changes on a post (2026 Workflow).

    Transitions: IN_REVIEW -> CHANGES_REQUESTED
    Allowed roles: Reviewer, Editor, Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "request_changes"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    if post.status != CMSPostStatus.IN_REVIEW.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot request changes from status: {post.status}",
        )

    previous_status = post.status

    # Update post
    post.status = CMSPostStatus.CHANGES_REQUESTED.value
    post.reviewed_at = datetime.now(UTC)
    post.reviewed_by_id = user_id
    post.review_notes = notes

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.CHANGES_REQUESTED.value,
        from_status=previous_status,
        to_status=CMSPostStatus.CHANGES_REQUESTED.value,
        performed_by_id=user_id,
        comment=notes,
        version_number=post.version,
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Changes requested on post {post_id} by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
            "review_notes": post.review_notes,
        },
        message="Changes requested on post",
    )


@router.post("/admin/posts/{post_id}/schedule", response_model=APIResponse[dict])
async def schedule_post(
    request: Request,
    post_id: UUID,
    scheduled_at: datetime = Query(..., description="Scheduled publish datetime (UTC)"),
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Schedule a post for future publishing (2026 Workflow).

    Transitions: APPROVED -> SCHEDULED
    Allowed roles: Editor, Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "schedule_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    # Validate scheduled_at is in the future
    now = datetime.now(UTC)
    if scheduled_at.tzinfo is None:
        scheduled_at = scheduled_at.replace(tzinfo=UTC)
    if scheduled_at <= now:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Scheduled time must be in the future",
        )

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Can schedule from APPROVED or DRAFT (for quick workflow)
    allowed_states = [CMSPostStatus.APPROVED.value, CMSPostStatus.DRAFT.value]
    if post.status not in allowed_states:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Post cannot be scheduled from status: {post.status}",
        )

    previous_status = post.status

    # Update post
    post.status = CMSPostStatus.SCHEDULED.value
    post.scheduled_at = scheduled_at

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.SCHEDULED.value,
        from_status=previous_status,
        to_status=CMSPostStatus.SCHEDULED.value,
        performed_by_id=user_id,
        comment=f"Scheduled for {scheduled_at.isoformat()}",
        version_number=post.version,
        extra_data={"scheduled_at": scheduled_at.isoformat()},
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} scheduled for {scheduled_at} by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
            "scheduled_at": post.scheduled_at.isoformat(),
        },
        message=f"Post scheduled for {scheduled_at.isoformat()}",
    )


@router.post("/admin/posts/{post_id}/publish", response_model=APIResponse[dict])
async def publish_post_immediately(
    request: Request,
    post_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Publish a post immediately (2026 Workflow).

    Transitions: APPROVED/SCHEDULED -> PUBLISHED
    Allowed roles: Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "publish_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Can publish from APPROVED, SCHEDULED, or DRAFT (for quick workflow)
    allowed_states = [
        CMSPostStatus.APPROVED.value,
        CMSPostStatus.SCHEDULED.value,
        CMSPostStatus.DRAFT.value,
    ]
    if post.status not in allowed_states:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Post cannot be published from status: {post.status}",
        )

    previous_status = post.status
    now = datetime.now(UTC)

    # Update post
    post.status = CMSPostStatus.PUBLISHED.value
    post.published_at = now

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.PUBLISHED.value,
        from_status=previous_status,
        to_status=CMSPostStatus.PUBLISHED.value,
        performed_by_id=user_id,
        comment="Published immediately",
        version_number=post.version,
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} published by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
            "published_at": post.published_at.isoformat(),
        },
        message="Post published successfully",
    )


@router.post("/admin/posts/{post_id}/unpublish", response_model=APIResponse[dict])
async def unpublish_post(
    request: Request,
    post_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Unpublish a post (2026 Workflow).

    Transitions: PUBLISHED -> UNPUBLISHED
    Allowed roles: Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "publish_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    if post.status != CMSPostStatus.PUBLISHED.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Post cannot be unpublished from status: {post.status}",
        )

    previous_status = post.status

    # Update post
    post.status = CMSPostStatus.UNPUBLISHED.value

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.UNPUBLISHED.value,
        from_status=previous_status,
        to_status=CMSPostStatus.UNPUBLISHED.value,
        performed_by_id=user_id,
        comment="Post unpublished",
        version_number=post.version,
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} unpublished by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
        },
        message="Post unpublished",
    )


@router.post("/admin/posts/{post_id}/archive", response_model=APIResponse[dict])
async def archive_post(
    request: Request,
    post_id: UUID,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Archive a post (2026 Workflow).

    Transitions: Any -> ARCHIVED
    Allowed roles: Editor-in-Chief, Admin, Super Admin
    """
    if not await check_cms_permission(request, "publish_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    previous_status = post.status

    # Update post
    post.status = CMSPostStatus.ARCHIVED.value

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.ARCHIVED.value,
        from_status=previous_status,
        to_status=CMSPostStatus.ARCHIVED.value,
        performed_by_id=user_id,
        comment="Post archived",
        version_number=post.version,
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} archived by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "status": post.status,
        },
        message="Post archived",
    )


@router.get("/admin/posts/{post_id}/workflow-history", response_model=APIResponse[dict])
async def get_post_workflow_history(
    request: Request,
    post_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Get workflow history for a post (2026 Workflow).
    Returns audit trail of all status changes and actions.
    """
    if not await check_cms_permission(request, "view_all_posts"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    # Verify post exists
    result = await db.execute(select(CMSPost).where(CMSPost.id == post_id))
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Count total
    count_result = await db.execute(
        select(func.count(CMSWorkflowLog.id)).where(CMSWorkflowLog.post_id == post_id)
    )
    total = count_result.scalar() or 0

    # Fetch workflow history
    result = await db.execute(
        select(CMSWorkflowLog)
        .where(CMSWorkflowLog.post_id == post_id)
        .order_by(desc(CMSWorkflowLog.created_at))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    logs = result.scalars().all()

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "history": [
                {
                    "id": str(log.id),
                    "action": log.action,
                    "from_status": log.from_status,
                    "to_status": log.to_status,
                    "performed_by_id": log.performed_by_id,
                    "comment": log.comment,
                    "version_number": log.version_number,
                    "extra_data": log.extra_data,
                    "created_at": (
                        log.created_at.isoformat() if log.created_at else None
                    ),
                }
                for log in logs
            ],
            "total": total,
            "page": page,
            "page_size": page_size,
        },
    )


@router.get("/admin/posts/{post_id}/versions", response_model=APIResponse[dict])
async def get_post_versions(
    request: Request,
    post_id: UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Get version history for a post (2026 Content Versioning).
    Returns all content snapshots for rollback and audit.
    """
    if not await check_cms_permission(request, "view_all_posts"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    # Verify post exists
    result = await db.execute(select(CMSPost).where(CMSPost.id == post_id))
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Count total
    count_result = await db.execute(
        select(func.count(CMSPostVersion.id)).where(CMSPostVersion.post_id == post_id)
    )
    total = count_result.scalar() or 0

    # Fetch versions
    result = await db.execute(
        select(CMSPostVersion)
        .where(CMSPostVersion.post_id == post_id)
        .order_by(desc(CMSPostVersion.version))
        .offset((page - 1) * page_size)
        .limit(page_size)
    )
    versions = result.scalars().all()

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "current_version": post.version,
            "versions": [
                {
                    "id": str(v.id),
                    "version": v.version,
                    "title": v.title,
                    "slug": v.slug,
                    "excerpt": v.excerpt,
                    "change_summary": v.change_summary,
                    "change_type": v.change_type,
                    "word_count": v.word_count,
                    "reading_time_minutes": v.reading_time_minutes,
                    "created_by_id": v.created_by_id,
                    "created_at": v.created_at.isoformat() if v.created_at else None,
                }
                for v in versions
            ],
            "total": total,
            "page": page,
            "page_size": page_size,
        },
    )


@router.post(
    "/admin/posts/{post_id}/restore-version/{version}", response_model=APIResponse[dict]
)
async def restore_post_version(
    request: Request,
    post_id: UUID,
    version: int,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse[dict]:
    """
    Restore a post to a previous version (2026 Content Versioning).
    Creates a new version with the restored content.
    """
    if not await check_cms_permission(request, "edit_any_post"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="CMS permission denied"
        )

    user_id = getattr(request.state, "user_id", None)

    # Get post
    result = await db.execute(
        select(CMSPost).where(and_(CMSPost.id == post_id, CMSPost.is_deleted == False))
    )
    post = result.scalar_one_or_none()

    if not post:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Post not found"
        )

    # Get the version to restore
    result = await db.execute(
        select(CMSPostVersion).where(
            and_(
                CMSPostVersion.post_id == post_id,
                CMSPostVersion.version == version,
            )
        )
    )
    version_to_restore = result.scalar_one_or_none()

    if not version_to_restore:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail=f"Version {version} not found"
        )

    # Create a snapshot of current state before restoring
    current_snapshot = CMSPostVersion(
        post_id=post.id,
        version=post.version,
        title=post.title,
        slug=post.slug,
        excerpt=post.excerpt,
        content=post.content,
        content_json=post.content_json,
        meta_title=post.meta_title,
        meta_description=post.meta_description,
        featured_image_url=post.featured_image_url,
        created_by_id=user_id,
        change_summary=f"Auto-saved before restoring to version {version}",
        word_count=post.word_count,
        reading_time_minutes=post.reading_time_minutes,
    )
    db.add(current_snapshot)

    # Restore content from version
    post.title = version_to_restore.title
    post.slug = version_to_restore.slug
    post.excerpt = version_to_restore.excerpt
    post.content = version_to_restore.content
    post.content_json = version_to_restore.content_json
    post.meta_title = version_to_restore.meta_title
    post.meta_description = version_to_restore.meta_description
    post.featured_image_url = version_to_restore.featured_image_url
    post.word_count = version_to_restore.word_count
    post.reading_time_minutes = version_to_restore.reading_time_minutes
    post.version += 1

    # Create workflow log
    workflow_log = CMSWorkflowLog(
        post_id=post.id,
        action=CMSWorkflowAction.RESTORED.value,
        from_status=post.status,
        to_status=post.status,
        performed_by_id=user_id,
        comment=f"Restored to version {version}",
        version_number=post.version,
        extra_data={"restored_from_version": version},
    )
    db.add(workflow_log)

    await db.commit()

    logger.info(f"Post {post_id} restored to version {version} by user {user_id}")

    return APIResponse(
        success=True,
        data={
            "post_id": str(post_id),
            "restored_from_version": version,
            "new_version": post.version,
        },
        message=f"Post restored to version {version}",
    )


# =============================================================================
# CMS User Management Endpoints
# =============================================================================


@router.get(
    "/admin/users",
    response_model=APIResponse,
    # Acts on users in every tenant: owner decision 2026-12-17 requires a
    # database-verified platform superadmin, not the CMS role alone.
    dependencies=[Depends(require_super_admin)],
)
async def list_cms_users(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse:
    """List all users with CMS roles. Requires manage_users permission."""
    if not await check_cms_permission(request, "manage_users"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CMS permission denied: manage_users required",
        )

    query = (
        select(User)
        .where(
            User.cms_role.isnot(None),
            User.is_deleted == False,
        )
        .order_by(User.cms_role, User.full_name)
        .limit(1000)
    )

    result = await db.execute(query)
    users = result.scalars().all()

    user_list = []
    for u in users:
        user_list.append(
            {
                "id": u.id,
                "email": u.email or "",
                "full_name": u.full_name or "",
                "cms_role": u.cms_role,
                "is_active": u.is_active,
                "last_login_at": (
                    u.last_login_at.isoformat() if u.last_login_at else None
                ),
                "avatar_url": u.avatar_url if hasattr(u, "avatar_url") else None,
            }
        )

    return APIResponse(
        success=True,
        data={"users": user_list, "total": len(user_list)},
    )


@router.get("/admin/me/permissions", response_model=APIResponse)
async def get_my_cms_permissions(
    request: Request,
) -> APIResponse:
    """Get current user's CMS permissions."""
    cms_role_str = getattr(request.state, "cms_role", None)
    if not cms_role_str:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="No CMS role assigned",
        )

    try:
        from app.models.cms import CMS_PERMISSIONS, CMSRole

        role = CMSRole(cms_role_str)
        permissions = CMS_PERMISSIONS.get(role, {})
    except (ValueError, KeyError):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Invalid CMS role: {cms_role_str}",
        )

    return APIResponse(
        success=True,
        data={"role": cms_role_str, "permissions": permissions},
    )


@router.post(
    "/admin/users/assign",
    response_model=APIResponse,
    # Acts on users in every tenant: owner decision 2026-12-17 requires a
    # database-verified platform superadmin, not the CMS role alone.
    dependencies=[Depends(require_super_admin)],
)
async def assign_cms_role(
    request: Request,
    body: CMSAssignRoleRequest,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse:
    """Assign a CMS role to an existing platform user."""
    if not await check_cms_permission(request, "manage_users"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CMS permission denied: manage_users required",
        )

    # Find the user
    query = select(User).where(User.id == body.user_id, User.is_deleted == False)
    result = await db.execute(query)
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    user.cms_role = body.cms_role
    await db.commit()

    return APIResponse(
        success=True,
        data={"id": user.id, "email": user.email or "", "cms_role": user.cms_role},
        message=f"CMS role '{body.cms_role}' assigned to user {user.id}",
    )


@router.patch(
    "/admin/users/{user_id}/role",
    response_model=APIResponse,
    # Acts on users in every tenant: owner decision 2026-12-17 requires a
    # database-verified platform superadmin, not the CMS role alone.
    dependencies=[Depends(require_super_admin)],
)
async def update_cms_role(
    request: Request,
    user_id: int,
    body: CMSUpdateRoleRequest,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse:
    """Change a CMS user's role."""
    if not await check_cms_permission(request, "manage_users"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CMS permission denied: manage_users required",
        )

    # Prevent changing own role
    current_user_id = getattr(request.state, "user_id", None)
    if current_user_id == user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot change your own CMS role",
        )

    query = select(User).where(User.id == user_id, User.is_deleted == False)
    result = await db.execute(query)
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )
    if not user.cms_role:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User does not have a CMS role",
        )

    user.cms_role = body.cms_role
    await db.commit()

    return APIResponse(
        success=True,
        data={"id": user.id, "cms_role": user.cms_role},
        message=f"CMS role updated to '{body.cms_role}'",
    )


@router.delete(
    "/admin/users/{user_id}/role",
    response_model=APIResponse,
    # Acts on users in every tenant: owner decision 2026-12-17 requires a
    # database-verified platform superadmin, not the CMS role alone.
    dependencies=[Depends(require_super_admin)],
)
async def revoke_cms_role(
    request: Request,
    user_id: int,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse:
    """Revoke CMS access from a user."""
    if not await check_cms_permission(request, "manage_users"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CMS permission denied: manage_users required",
        )

    current_user_id = getattr(request.state, "user_id", None)
    if current_user_id == user_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot revoke your own CMS access",
        )

    query = select(User).where(User.id == user_id, User.is_deleted == False)
    result = await db.execute(query)
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    user.cms_role = None
    await db.commit()

    return APIResponse(
        success=True,
        message=f"CMS access revoked for user {user_id}",
    )


@router.post(
    "/admin/users/invite",
    response_model=APIResponse,
    # Acts on users in every tenant: owner decision 2026-12-17 requires a
    # database-verified platform superadmin, not the CMS role alone.
    dependencies=[Depends(require_super_admin)],
)
async def invite_cms_user(
    request: Request,
    body: CMSInviteUserRequest,
    db: AsyncSession = Depends(get_async_session),
) -> APIResponse:
    """Create a new user account with a CMS role."""
    if not await check_cms_permission(request, "manage_users"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="CMS permission denied: manage_users required",
        )

    from app.base_models import UserRole
    from app.core.security import encrypt_pii, get_password_hash, hash_pii_for_lookup

    # Check if email already exists
    # Same keyed hash login and registration use; a plain sha256 here meant
    # an invited CMS user could never be found at sign-in.
    email_hash = hash_pii_for_lookup(body.email.lower().strip())
    # Across all tenants: under RLS this goes through migration 069's lookup.
    from app.db.auth_lookup import scope_to_tenant, users_by_email_hash

    if await users_by_email_hash(db, email_hash):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with this email already exists",
        )

    # CMS users live on the global tenant 1. Name it once and use it for both
    # the row and its PII key, so this path joins the per-tenant key scheme
    # (AUTH-05) rather than silently falling back to the global key.
    cms_tenant_id = 1
    # The new row belongs to the CMS tenant, whatever tenant the caller is in;
    # check_cms_permission("manage_users") above authorizes that write.
    await scope_to_tenant(db, cms_tenant_id)

    # Create the user
    new_user = User(
        email=encrypt_pii(body.email.lower().strip(), cms_tenant_id),
        email_hash=email_hash,
        password_hash=get_password_hash(body.password),
        full_name=encrypt_pii(body.full_name, cms_tenant_id),
        role=UserRole.VIEWER,  # Minimal platform role
        cms_role=body.cms_role,
        is_active=True,
        is_verified=True,
        tenant_id=cms_tenant_id,
    )
    db.add(new_user)
    await db.commit()

    return APIResponse(
        success=True,
        data={"id": new_user.id, "email": body.email, "cms_role": new_user.cms_role},
        message=f"CMS user created with role '{body.cms_role}'",
    )
