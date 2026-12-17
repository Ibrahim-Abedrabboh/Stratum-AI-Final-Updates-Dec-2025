# =============================================================================
# Stratum AI - Real-time platform endpoints
# =============================================================================
"""HTTP endpoints for the real-time (WebSocket) layer, mounted at the app root.

``/ws/stats`` reports connection counts for every tenant, so it is a platform
view and requires a database-verified superadmin (B-060).
"""

from typing import Any, Dict

from fastapi import APIRouter, Depends

from app.auth.permissions import require_super_admin
from app.core.websocket import ws_manager

realtime_router = APIRouter(tags=["Real-Time"])


@realtime_router.get("/ws/stats", dependencies=[Depends(require_super_admin)])
async def websocket_stats() -> Dict[str, Any]:
    """Get WebSocket connection statistics across all tenants (superadmin only)."""
    return ws_manager.get_stats()
