# =============================================================================
# Stratum AI - Digital Asset Management Endpoints
# =============================================================================
"""
Creative asset management for DAM functionality.
Implements Module B: Digital Asset Management.
"""

import uuid
from pathlib import Path
from typing import List, Optional

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.core.uploads import enforce_content_length, read_upload_capped
from app.db.session import get_async_session
from app.models import AssetType, CreativeAsset
from app.schemas import (
    APIResponse,
    CreativeAssetCreate,
    CreativeAssetResponse,
    CreativeAssetUpdate,
    PaginatedResponse,
)
from app.services.asset_fatigue import FATIGUED_THRESHOLD, asset_fatigue_score
from app.services.storage import LocalObjectStorage, StorageError, get_object_storage

logger = get_logger(__name__)
router = APIRouter()

# Allowed MIME types and max size (20MB)
ALLOWED_MIME_TYPES = {
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/svg+xml",
    "video/mp4",
    "video/webm",
    "video/quicktime",
    "text/html",
}
MAX_FILE_SIZE = 20 * 1024 * 1024  # 20MB

# Map MIME type to AssetType
MIME_TO_ASSET_TYPE = {
    "image/jpeg": "image",
    "image/png": "image",
    "image/gif": "image",
    "image/webp": "image",
    "image/svg+xml": "image",
    "video/mp4": "video",
    "video/webm": "video",
    "video/quicktime": "video",
    "text/html": "html5",
}

# Whitelist of safe file extensions mapped to expected MIME types
# Used to validate that uploaded files match their claimed content type
ALLOWED_EXTENSIONS = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".gif": "image/gif",
    ".webp": "image/webp",
    ".svg": "image/svg+xml",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
    ".mov": "video/quicktime",
    ".html": "text/html",
    ".htm": "text/html",
}


def _validate_file_extension(filename: str | None, content_type: str) -> None:
    """Validate that file extension matches claimed MIME type to prevent spoofing."""
    if not filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Filename is required",
        )
    ext = Path(filename).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file extension: {ext}. Allowed: {', '.join(sorted(ALLOWED_EXTENSIONS.keys()))}",
        )
    expected_mime = ALLOWED_EXTENSIONS[ext]
    if content_type != expected_mime:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"File extension '{ext}' does not match content type '{content_type}'. Expected: {expected_mime}",
        )


@router.post(
    "/upload",
    response_model=APIResponse[CreativeAssetResponse],
    status_code=status.HTTP_201_CREATED,
)
async def upload_asset(
    request: Request,
    file: UploadFile = File(...),
    folder_id: Optional[str] = Form(None),
    name: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_async_session),
):
    """
    Upload a creative asset file.

    Accepts multipart/form-data with:
    - file: The asset file (image, video, or HTML5)
    - folder_id: Optional folder to place the asset in
    - name: Optional display name (defaults to filename)
    """
    tenant_id = getattr(request.state, "tenant_id", None)

    # Validate MIME type and file extension to prevent MIME spoofing
    content_type = file.content_type or "application/octet-stream"
    _validate_file_extension(file.filename, content_type)
    if content_type not in ALLOWED_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported file type: {content_type}. Allowed: {', '.join(sorted(ALLOWED_MIME_TYPES))}",
        )

    # Read the body with a streaming cap (API-001) — reject oversized uploads
    # before they load fully into memory. Content-Length gives an early 413.
    enforce_content_length(request.headers.get("content-length"), MAX_FILE_SIZE)
    contents = await read_upload_capped(file, MAX_FILE_SIZE)

    # Generate unique filename
    ext = Path(file.filename or "file").suffix or ".bin"
    unique_name = f"{uuid.uuid4().hex}{ext}"

    # Sanitize tenant_id to prevent path traversal
    tenant_id_safe = str(tenant_id or "default")
    if any(c in tenant_id_safe for c in ("/", "\\", "..", "\x00")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid tenant identifier",
        )

    # Persist via the configured object storage backend (local volume or S3/R2).
    # On Railway the container FS is ephemeral, so the 's3' backend is what keeps
    # assets alive across redeploys; the storage layer owns durability + the URL.
    object_key = f"{tenant_id_safe}/{unique_name}"
    try:
        file_url = await get_object_storage().save(object_key, contents, content_type)
    except StorageError as exc:
        logger.error("asset_upload_storage_failed", key=object_key, error=str(exc))
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to store uploaded file",
        )

    # Determine asset type from MIME
    asset_type_str = MIME_TO_ASSET_TYPE.get(content_type, "image")

    # Create DB record
    display_name = name or file.filename or unique_name
    asset = CreativeAsset(
        tenant_id=tenant_id,
        name=display_name,
        asset_type=asset_type_str,
        file_url=file_url,
        file_size_bytes=len(contents),
        file_format=content_type,
        folder=folder_id,
    )

    db.add(asset)
    await db.commit()
    await db.refresh(asset)

    logger.info(
        "asset_uploaded", asset_id=asset.id, tenant_id=tenant_id, size=len(contents)
    )

    return APIResponse(
        success=True,
        data=CreativeAssetResponse.model_validate(asset),
        message="Asset uploaded successfully",
    )


@router.get("", response_model=APIResponse[PaginatedResponse[CreativeAssetResponse]])
async def list_assets(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    asset_type: Optional[AssetType] = None,
    folder: Optional[str] = None,
    tags: Optional[List[str]] = Query(None),
    min_fatigue_score: Optional[float] = None,
    max_fatigue_score: Optional[float] = None,
):
    """
    List creative assets with filtering.

    Args:
        asset_type: Filter by asset type
        folder: Filter by folder
        tags: Filter by tags
        min_fatigue_score: Minimum fatigue score
        max_fatigue_score: Maximum fatigue score
    """
    tenant_id = getattr(request.state, "tenant_id", None)

    query = select(CreativeAsset).where(
        CreativeAsset.tenant_id == tenant_id,
        CreativeAsset.is_deleted == False,
    )

    if asset_type:
        query = query.where(CreativeAsset.asset_type == asset_type)
    if folder:
        query = query.where(CreativeAsset.folder == folder)
    if tags:
        for tag in tags:
            query = query.where(CreativeAsset.tags.contains([tag]))
    if min_fatigue_score is not None:
        query = query.where(CreativeAsset.fatigue_score >= min_fatigue_score)
    if max_fatigue_score is not None:
        query = query.where(CreativeAsset.fatigue_score <= max_fatigue_score)

    # Count total
    count_query = select(func.count()).select_from(query.subquery())
    total_result = await db.execute(count_query)
    total = total_result.scalar()

    # Pagination
    offset = (page - 1) * page_size
    query = (
        query.order_by(CreativeAsset.created_at.desc()).offset(offset).limit(page_size)
    )

    result = await db.execute(query)
    assets = result.scalars().all()

    return APIResponse(
        success=True,
        data=PaginatedResponse(
            items=[CreativeAssetResponse.model_validate(a) for a in assets],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=(total + page_size - 1) // page_size,
        ),
    )


@router.get("/folders")
async def list_folders(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
):
    """Get list of unique folders."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(CreativeAsset.folder)
        .where(
            CreativeAsset.tenant_id == tenant_id,
            CreativeAsset.is_deleted == False,
            CreativeAsset.folder.isnot(None),
        )
        .distinct()
    )
    folders = [row[0] for row in result.all()]

    return APIResponse(success=True, data=folders)


@router.get("/fatigued", response_model=APIResponse[List[CreativeAssetResponse]])
async def get_fatigued_assets(
    request: Request,
    db: AsyncSession = Depends(get_async_session),
    threshold: float = Query(FATIGUED_THRESHOLD, ge=0, le=100),
    limit: int = Query(20, ge=1, le=100),
):
    """
    Get assets with high fatigue scores.
    Useful for identifying creatives that need refreshing.
    """
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(CreativeAsset)
        .where(
            CreativeAsset.tenant_id == tenant_id,
            CreativeAsset.is_deleted == False,
            CreativeAsset.fatigue_score >= threshold,
        )
        .order_by(CreativeAsset.fatigue_score.desc())
        .limit(limit)
    )
    assets = result.scalars().all()

    return APIResponse(
        success=True,
        data=[CreativeAssetResponse.model_validate(a) for a in assets],
    )


@router.get("/{asset_id}", response_model=APIResponse[CreativeAssetResponse])
async def get_asset(
    request: Request,
    asset_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Get asset details."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(CreativeAsset).where(
            CreativeAsset.id == asset_id,
            CreativeAsset.tenant_id == tenant_id,
            CreativeAsset.is_deleted == False,
        )
    )
    asset = result.scalar_one_or_none()

    if not asset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Asset not found",
        )

    return APIResponse(
        success=True,
        data=CreativeAssetResponse.model_validate(asset),
    )


@router.get("/{asset_id}/file", response_class=FileResponse)
async def get_asset_file(
    request: Request,
    asset_id: int,
    db: AsyncSession = Depends(get_async_session),
) -> FileResponse:
    """Return an uploaded asset's file to the tenant that owns it.

    Only files held by the local storage backend are served. Assets whose
    ``file_url`` is an external link (S3/R2, a CDN) are loaded from there.
    """
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(CreativeAsset).where(
            CreativeAsset.id == asset_id,
            CreativeAsset.tenant_id == tenant_id,
            CreativeAsset.is_deleted == False,
        )
    )
    asset = result.scalar_one_or_none()
    path = (
        await run_in_threadpool(
            LocalObjectStorage().resolve, asset.file_url, asset.tenant_id
        )
        if asset
        else None
    )

    # One answer for "not yours", "not stored here" and "file missing", so the
    # reply does not reveal which asset IDs exist.
    if asset is None or path is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Asset file not found",
        )

    media_type = ALLOWED_EXTENSIONS.get(path.suffix.lower(), "application/octet-stream")
    # HTML and SVG can carry scripts, so they are only ever offered as downloads.
    can_run_scripts = media_type in ("text/html", "image/svg+xml")
    is_media = media_type.startswith(("image/", "video/"))
    return FileResponse(
        path,
        media_type=media_type,
        filename=asset.name,
        content_disposition_type=(
            "inline" if is_media and not can_run_scripts else "attachment"
        ),
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post(
    "",
    response_model=APIResponse[CreativeAssetResponse],
    status_code=status.HTTP_201_CREATED,
)
async def create_asset(
    request: Request,
    asset_data: CreativeAssetCreate,
    db: AsyncSession = Depends(get_async_session),
):
    """Create a new creative asset."""
    tenant_id = getattr(request.state, "tenant_id", None)

    # mode="json" coerces HttpUrl fields (file_url / thumbnail_url) to plain
    # strings; the raw HttpUrl objects can't be encoded by the asyncpg driver.
    asset = CreativeAsset(
        tenant_id=tenant_id,
        **asset_data.model_dump(mode="json"),
    )

    db.add(asset)
    await db.commit()
    await db.refresh(asset)

    logger.info("asset_created", asset_id=asset.id, tenant_id=tenant_id)

    return APIResponse(
        success=True,
        data=CreativeAssetResponse.model_validate(asset),
        message="Asset created successfully",
    )


@router.patch("/{asset_id}", response_model=APIResponse[CreativeAssetResponse])
async def update_asset(
    request: Request,
    asset_id: int,
    update_data: CreativeAssetUpdate,
    db: AsyncSession = Depends(get_async_session),
):
    """Update an asset."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(CreativeAsset).where(
            CreativeAsset.id == asset_id,
            CreativeAsset.tenant_id == tenant_id,
            CreativeAsset.is_deleted == False,
        )
    )
    asset = result.scalar_one_or_none()

    if not asset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Asset not found",
        )

    for field, value in update_data.model_dump(exclude_unset=True).items():
        setattr(asset, field, value)

    await db.commit()
    await db.refresh(asset)

    return APIResponse(
        success=True,
        data=CreativeAssetResponse.model_validate(asset),
        message="Asset updated successfully",
    )


@router.delete("/{asset_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_asset(
    request: Request,
    asset_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """Soft delete an asset."""
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(CreativeAsset).where(
            CreativeAsset.id == asset_id,
            CreativeAsset.tenant_id == tenant_id,
            CreativeAsset.is_deleted == False,
        )
    )
    asset = result.scalar_one_or_none()

    if not asset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Asset not found",
        )

    asset.soft_delete()
    await db.commit()

    logger.info("asset_deleted", asset_id=asset_id)


@router.post("/{asset_id}/calculate-fatigue")
async def calculate_fatigue_score(
    request: Request,
    asset_id: int,
    db: AsyncSession = Depends(get_async_session),
):
    """
    Recalculate fatigue score for an asset.

    Fatigue is calculated based on:
    - Times used
    - Time since first use
    - CTR trend (if decreasing)
    - Impressions volume
    """
    tenant_id = getattr(request.state, "tenant_id", None)

    result = await db.execute(
        select(CreativeAsset).where(
            CreativeAsset.id == asset_id,
            CreativeAsset.tenant_id == tenant_id,
        )
    )
    asset = result.scalar_one_or_none()

    if not asset:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Asset not found",
        )

    asset.fatigue_score = asset_fatigue_score(asset)
    await db.commit()

    return APIResponse(
        success=True,
        data={"fatigue_score": asset.fatigue_score},
        message="Fatigue score calculated",
    )
