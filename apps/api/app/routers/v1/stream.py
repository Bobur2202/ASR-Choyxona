from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import StreamingResponse

from app.core.sse import SseEventBus
from app.dependencies.auth import get_optional_user, require_admin, require_roles
from app.models.enums import UserRole
from app.models.user import User
from app.schemas.common import ErrorResponse

router = APIRouter(prefix="/stream", tags=["Real-Time SSE"])


def _get_bus(request: Request) -> SseEventBus:
    bus = getattr(request.app.state, "sse_bus", None)
    if not isinstance(bus, SseEventBus):
        bus = SseEventBus()
        request.app.state.sse_bus = bus
    return bus


@router.get(
    "/kitchen",
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Oshxona uchun SSE oqimi (kitchen/manager/owner)",
)
async def stream_kitchen(
    request: Request,
    once: bool = Query(default=False),
    _user: User = Depends(require_roles(UserRole.KITCHEN, UserRole.MANAGER, UserRole.OWNER)),
) -> StreamingResponse:
    bus = _get_bus(request)
    return StreamingResponse(
        bus.subscribe("kitchen", once=once),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get(
    "/waiters",
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Ofitsiantlar uchun SSE oqimi (waiter/manager/owner)",
)
async def stream_waiters(
    request: Request,
    once: bool = Query(default=False),
    _user: User = Depends(require_roles(UserRole.WAITER, UserRole.MANAGER, UserRole.OWNER)),
) -> StreamingResponse:
    bus = _get_bus(request)
    return StreamingResponse(
        bus.subscribe("waiters", once=once),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get(
    "/admin",
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Adminlar uchun SSE oqimi (manager/owner)",
)
async def stream_admin(
    request: Request,
    once: bool = Query(default=False),
    _user: User = Depends(require_admin),
) -> StreamingResponse:
    bus = _get_bus(request)
    return StreamingResponse(
        bus.subscribe("admin", once=once),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get(
    "/menu",
    summary="Mijozlar uchun stop-list va menyu SSE oqimi (ochiq)",
)
async def stream_menu_updates(
    request: Request,
    once: bool = Query(default=False),
    _guest: User | None = Depends(get_optional_user),
) -> StreamingResponse:
    bus = _get_bus(request)
    return StreamingResponse(
        bus.subscribe("menu", once=once),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
