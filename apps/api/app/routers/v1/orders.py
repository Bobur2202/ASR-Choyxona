from fastapi import APIRouter, Depends, Header, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.sse import SseEventBus
from app.dependencies.auth import (
    get_app_settings,
    get_current_user,
    get_optional_user,
    require_admin,
    require_staff,
)
from app.models.enums import OrderStatus, OrderType, WaiterCallStatus
from app.models.user import User
from app.routers.v1.catalog import PublicMenuVariantRead
from app.schemas.common import ErrorResponse
from app.schemas.order import (
    AdminMenuItemRead,
    KitchenPreorderRead,
    MenuItemAdminPatch,
    MenuItemStockPatch,
    OrderCreateRequest,
    OrderPaymentPatchRequest,
    OrderRead,
    OrderStatusPatchRequest,
    QrOrderCreateRequest,
    QrScanRequest,
    QrTokenRead,
    SessionBillRead,
    StaffOrderCreateRequest,
    StaffOrderRead,
    StaffTableSessionSummary,
    TableSessionRead,
    WaiterCallCreateRequest,
    WaiterCallDetailRead,
    WaiterCallRead,
    WaiterCallStatusPatchRequest,
)
from app.services.notification_service import NotificationService
from app.services.order_service import OrderService

router = APIRouter(tags=["Orders, Kitchen & QR"])


def _build_order_service(request: Request, db: AsyncSession) -> OrderService:
    settings = get_app_settings(request)
    sse_bus = getattr(request.app.state, "sse_bus", None)
    if not isinstance(sse_bus, SseEventBus):
        sse_bus = None
    return OrderService(
        session=db,
        settings=settings,
        redis=getattr(request.app.state, "redis", None),
        sse_bus=sse_bus,
    )


@router.post(
    "/orders",
    response_model=OrderRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Preorder yoki takeaway buyurtma yaratish",
)
async def create_order(
    payload: OrderCreateRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> OrderRead:
    service = _build_order_service(request, db)
    order = await service.create_order(
        order_type=payload.type,
        items_input=payload.items,
        booking_id=payload.booking_id,
        space_id=payload.space_id,
        user=current_user,
        notes=payload.notes,
    )
    await NotificationService(
        session=db,
        settings=get_app_settings(request),
    ).notify_kitchen_new_order(order)
    await db.commit()
    return OrderRead.model_validate(order)


@router.get(
    "/orders/my",
    response_model=list[OrderRead],
    responses={401: {"model": ErrorResponse}},
    summary="Foydalanuvchining o'z buyurtmalari",
)
async def list_my_orders(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[OrderRead]:
    orders = await _build_order_service(request, db).list_user_orders(current_user.id)
    return [OrderRead.model_validate(o) for o in orders]


@router.get(
    "/kitchen/preorders",
    response_model=list[KitchenPreorderRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Oshxona uchun bron vaqti bo'yicha pre-order ro'yxati",
)
async def list_kitchen_preorders(
    request: Request,
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> list[KitchenPreorderRead]:
    return await _build_order_service(request, db).list_kitchen_preorders()


@router.get(
    "/staff/orders",
    response_model=list[StaffOrderRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Kanban va KDS uchun barcha buyurtmalar ro'yxati",
)
async def list_staff_orders(
    request: Request,
    status_filter: OrderStatus | None = Query(default=None, alias="status"),
    order_type: OrderType | None = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> list[StaffOrderRead]:
    return await _build_order_service(request, db).list_staff_orders(
        status_filter=status_filter,
        order_type=order_type,
        limit=limit,
    )


@router.post(
    "/staff/orders",
    response_model=OrderRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Ofitsiant qo'lda joy/sessiyaga buyurtma qo'shishi",
)
async def staff_create_order(
    payload: StaffOrderCreateRequest,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> OrderRead:
    ip = request.client.host if request.client else None
    order = await _build_order_service(request, db).create_staff_order(
        payload=payload,
        staff=staff,
        ip_address=ip,
    )
    await db.commit()
    return OrderRead.model_validate(order)


@router.get(
    "/staff/sessions",
    response_model=list[StaffTableSessionSummary],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Ofitsiantlar uchun faol stol sessiyalari ro'yxati",
)
async def list_staff_sessions(
    request: Request,
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> list[StaffTableSessionSummary]:
    return await _build_order_service(request, db).list_active_sessions()


@router.get(
    "/staff/waiter-calls",
    response_model=list[WaiterCallDetailRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Ofitsiant chaqiruvlari ro'yxati",
)
async def list_staff_waiter_calls(
    request: Request,
    status_filter: WaiterCallStatus | None = Query(default=None, alias="status"),
    limit: int = Query(default=100, ge=1, le=300),
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> list[WaiterCallDetailRead]:
    return await _build_order_service(request, db).list_waiter_calls(
        status_filter=status_filter,
        limit=limit,
    )


@router.patch(
    "/staff/orders/{order_id}/status",
    response_model=OrderRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Buyurtma holatini yangilash",
)
async def update_order_status(
    order_id: int,
    payload: OrderStatusPatchRequest,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> OrderRead:
    ip = request.client.host if request.client else None
    order = await _build_order_service(request, db).update_order_status(
        order_id=order_id,
        new_status=payload.status,
        staff=staff,
        ip_address=ip,
    )
    await db.commit()
    return OrderRead.model_validate(order)


@router.patch(
    "/staff/orders/{order_id}/payment",
    response_model=OrderRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Choyxonada to'lov usuli va to'langanlik holatini belgilash",
)
async def update_order_payment(
    order_id: int,
    payload: OrderPaymentPatchRequest,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> OrderRead:
    ip = request.client.host if request.client else None
    order = await _build_order_service(request, db).mark_order_payment(
        order_id=order_id,
        payment_method=payload.payment_method,
        paid=payload.paid,
        staff=staff,
        ip_address=ip,
    )
    await db.commit()
    return OrderRead.model_validate(order)


@router.patch(
    "/staff/menu/{item_id}/stock",
    response_model=AdminMenuItemRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Taomni stop-listga kiritish/chiqarish (jonli SSE yuboriladi)",
)
async def toggle_menu_item_stock(
    item_id: int,
    payload: MenuItemStockPatch,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> AdminMenuItemRead:
    ip = request.client.host if request.client else None
    item = await _build_order_service(request, db).set_menu_item_stock(
        item_id=item_id,
        in_stock=payload.in_stock,
        staff=staff,
        ip_address=ip,
    )
    await db.commit()
    return AdminMenuItemRead.model_validate(item)


@router.get(
    "/admin/menu",
    response_model=list[dict[str, object]],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Admin/xodimlar uchun to'liq menyu (stop-list va needs_review bilan)",
)
async def list_admin_menu(
    request: Request,
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> list[dict[str, object]]:
    categories = await _build_order_service(request, db).list_all_categories_for_admin()
    return [
        {
            "id": cat.id,
            "code": cat.code,
            "name_uz": cat.name_uz,
            "items": [
                {
                    **AdminMenuItemRead.model_validate(item).model_dump(),
                    "variants": [
                        PublicMenuVariantRead.model_validate(v).model_dump() for v in item.variants
                    ],
                }
                for item in cat.items
            ],
        }
        for cat in categories
    ]


@router.patch(
    "/admin/menu/{item_id}",
    response_model=AdminMenuItemRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Admin taom narxi/holatini yangilashi",
)
async def admin_update_menu_item(
    item_id: int,
    payload: MenuItemAdminPatch,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminMenuItemRead:
    ip = request.client.host if request.client else None
    item = await _build_order_service(request, db).admin_patch_menu_item(
        item_id=item_id,
        patch=payload,
        admin=admin,
        ip_address=ip,
    )
    await db.commit()
    return AdminMenuItemRead.model_validate(item)


@router.get(
    "/admin/spaces/{space_id}/qr",
    response_model=QrTokenRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Joy uchun imzolangan QR tokenini olish",
)
async def get_space_qr(
    space_id: int,
    request: Request,
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> QrTokenRead:
    return await _build_order_service(request, db).get_space_qr_token(space_id=space_id)


@router.post(
    "/admin/spaces/{space_id}/qr/rotate",
    response_model=QrTokenRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Joy QR tokenini yangilash (eski QR kodlarni bekor qilish)",
)
async def rotate_space_qr(
    space_id: int,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> QrTokenRead:
    ip = request.client.host if request.client else None
    result = await _build_order_service(request, db).rotate_space_qr_token(
        space_id=space_id,
        actor=admin,
        ip_address=ip,
    )
    await db.commit()
    return result


@router.post(
    "/qr/scan",
    response_model=TableSessionRead,
    responses={
        401: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
    },
    summary="Joy QR kodini skanerlab stol sessiyasini ochish",
)
async def scan_qr(
    payload: QrScanRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> TableSessionRead:
    client_ip = request.client.host if request.client else "unknown"
    session_read = await _build_order_service(request, db).scan_qr_and_open_session(
        qr_token=payload.qr_token,
        client_ip=client_ip,
    )
    await db.commit()
    return session_read


@router.post(
    "/qr/sessions/{session_id}/orders",
    response_model=OrderRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="QR stol sessiyasida dine_in buyurtma qo'shish",
)
async def create_qr_session_order(
    session_id: int,
    payload: QrOrderCreateRequest,
    request: Request,
    x_session_token: str | None = Header(default=None),
    user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> OrderRead:
    service = _build_order_service(request, db)
    tbl_session = await service.verify_table_session(
        session_id=session_id,
        session_token=x_session_token,
    )
    order = await service.create_order(
        order_type=OrderType.DINE_IN,
        items_input=payload.items,
        booking_id=tbl_session.booking_id,
        space_id=tbl_session.space_id,
        session_id=tbl_session.id,
        user=user,
        notes=payload.notes,
    )
    await NotificationService(
        session=db,
        settings=get_app_settings(request),
    ).notify_kitchen_new_order(order)
    await db.commit()
    return OrderRead.model_validate(order)


@router.post(
    "/qr/sessions/{session_id}/calls",
    response_model=WaiterCallRead,
    status_code=status.HTTP_201_CREATED,
    responses={401: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
    summary="QR sessiyadan ofitsiant chaqirish yoki hisob so'rash",
)
async def create_qr_waiter_call(
    session_id: int,
    payload: WaiterCallCreateRequest,
    request: Request,
    x_session_token: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> WaiterCallRead:
    service = _build_order_service(request, db)
    tbl_session = await service.verify_table_session(
        session_id=session_id,
        session_token=x_session_token,
    )
    call = await service.create_waiter_call(
        session=tbl_session,
        call_type=payload.type,
    )
    await NotificationService(
        session=db,
        settings=get_app_settings(request),
    ).notify_staff_waiter_call(call=call, space_id=tbl_session.space_id)
    await db.commit()
    return WaiterCallRead.model_validate(call)


@router.get(
    "/qr/sessions/{session_id}/bill",
    response_model=SessionBillRead,
    responses={401: {"model": ErrorResponse}},
    summary="QR sessiya joriy hisobi (faqat ko'rsatish uchun)",
)
async def get_qr_session_bill(
    session_id: int,
    request: Request,
    x_session_token: str | None = Header(default=None),
    db: AsyncSession = Depends(get_db),
) -> SessionBillRead:
    service = _build_order_service(request, db)
    tbl_session = await service.verify_table_session(
        session_id=session_id,
        session_token=x_session_token,
    )
    return await service.get_session_bill(session=tbl_session)


@router.post(
    "/staff/sessions/{session_id}/close",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Xodim QR sessiyasini yopishi",
)
async def staff_close_session(
    session_id: int,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    ip = request.client.host if request.client else None
    tbl_session = await _build_order_service(request, db).close_session(
        session_id=session_id,
        staff=staff,
        ip_address=ip,
    )
    await db.commit()
    return {
        "session_id": tbl_session.id,
        "closed_at": tbl_session.closed_at,
    }


@router.patch(
    "/staff/waiter-calls/{call_id}",
    response_model=WaiterCallRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Ofitsiant chaqiruvi holatini yangilash",
)
async def staff_update_waiter_call(
    call_id: int,
    payload: WaiterCallStatusPatchRequest,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> WaiterCallRead:
    call = await _build_order_service(request, db).update_waiter_call_status(
        call_id=call_id,
        new_status=payload.status,
        staff=staff,
    )
    await db.commit()
    return WaiterCallRead.model_validate(call)
