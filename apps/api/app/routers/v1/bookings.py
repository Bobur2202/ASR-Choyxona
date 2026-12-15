from datetime import date as date_type
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import normalize_uz_phone
from app.core.sse import SseEventBus
from app.dependencies.auth import (
    get_app_settings,
    get_current_user,
    require_admin,
    require_staff,
    require_verified_phone,
)
from app.models.booking import Booking
from app.models.enums import BookingSource, BookingStatus, UserRole
from app.models.user import User
from app.schemas.booking import (
    BookingCreateRequest,
    BookingRead,
    BookingRejectRequest,
    BookingRescheduleRequest,
    EventRequestCreate,
    EventRequestRead,
    StaffPhoneBookingRequest,
    WalkInBookingRequest,
)
from app.schemas.common import ErrorResponse
from app.services.booking_service import BookingService
from app.services.notification_service import NotificationService

router = APIRouter(tags=["Bookings & Events"])


async def _publish_booking_sse(
    request: Request,
    event: str,
    booking_id: int,
    space_id: int | None = None,
    status_val: str | None = None,
) -> None:
    sse_bus = getattr(request.app.state, "sse_bus", None)
    if isinstance(sse_bus, SseEventBus):
        await sse_bus.publish(
            channels=["admin", "waiters", "menu"],
            event=event,
            data={"booking_id": booking_id, "space_id": space_id, "status": status_val},
        )


@router.get(
    "/staff/bookings",
    response_model=list[BookingRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Xodim va adminlar uchun bronlar ro'yxati (shaxmatka va ro'yxat)",
)
async def list_staff_bookings(
    date: date_type | None = Query(default=None),
    status_filter: BookingStatus | None = Query(default=None, alias="status"),
    space_id: int | None = Query(default=None),
    search: str | None = Query(default=None, max_length=120),
    limit: int = Query(default=300, ge=1, le=1000),
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> list[BookingRead]:
    stmt = select(Booking).order_by(Booking.created_at.desc())
    if status_filter is not None:
        stmt = stmt.where(Booking.status == status_filter)
    if space_id is not None:
        stmt = stmt.where(Booking.space_id == space_id)
    bookings = list((await db.execute(stmt)).scalars().all())

    tz = ZoneInfo("Asia/Tashkent")
    q = search.strip().lower() if search else ""
    filtered: list[Booking] = []
    for b in bookings:
        if date is not None:
            local_start = b.during.start_utc.astimezone(tz).date()
            local_end = b.during.end_utc.astimezone(tz).date()
            if not (local_start <= date <= local_end):
                continue
        if q:
            haystack = f"{b.guest_name} {b.guest_phone} {b.comment or ''}".lower()
            if q not in haystack:
                continue
        filtered.append(b)
        if len(filtered) >= limit:
            break

    filtered.sort(key=lambda item: item.during.start_utc)
    return [BookingRead.from_orm_booking(b) for b in filtered]


@router.post(
    "/bookings",
    response_model=BookingRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Mijoz bron yaratishi (telefon tasdiqlangan bo'lishi shart, status=pending)",
)
async def create_client_booking(
    payload: BookingCreateRequest,
    request: Request,
    current_user: User = Depends(require_verified_phone),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    service = BookingService(db)
    booking = await service.create_booking(
        space_id=payload.space_id,
        guest_name=current_user.full_name,
        guest_phone=current_user.phone or "-",
        start_at=payload.start_at,
        end_at=payload.end_at,
        guests_count=payload.guests_count,
        source=BookingSource.TMA if current_user.telegram_id else BookingSource.WEB,
        purpose=payload.purpose,
        user_id=current_user.id,
        comment=payload.comment,
    )
    settings = get_app_settings(request)
    await NotificationService(session=db, settings=settings).notify_booking_received(booking)
    await db.commit()
    await _publish_booking_sse(
        request, "booking.created", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.get(
    "/bookings/my",
    response_model=list[BookingRead],
    responses={401: {"model": ErrorResponse}},
    summary="Mijozning o'z bronlari ro'yxati",
)
async def list_my_bookings(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[BookingRead]:
    bookings = await BookingService(db).list_user_bookings(current_user.id)
    return [BookingRead.from_orm_booking(b) for b in bookings]


@router.post(
    "/bookings/{booking_id}/cancel",
    response_model=BookingRead,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Mijoz (yoki xodim) bronni bekor qilishi",
)
async def cancel_booking(
    booking_id: int,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    is_staff = current_user.role in (
        UserRole.WAITER,
        UserRole.KITCHEN,
        UserRole.MANAGER,
        UserRole.OWNER,
    )
    booking = await BookingService(db).cancel_booking(
        booking_id=booking_id,
        actor=current_user,
        is_staff_override=is_staff,
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.updated", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.patch(
    "/bookings/{booking_id}/confirm",
    response_model=BookingRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Bronni tasdiqlash (manager/owner)",
)
async def confirm_booking(
    booking_id: int,
    request: Request,
    manager: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    settings = get_app_settings(request)
    ip = request.client.host if request.client else None
    booking = await BookingService(db).confirm_booking(
        booking_id=booking_id,
        manager=manager,
        settings=settings,
        ip_address=ip,
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.updated", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.patch(
    "/bookings/{booking_id}/reject",
    response_model=BookingRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Bronni rad etish (manager/owner)",
)
async def reject_booking(
    booking_id: int,
    request: Request,
    payload: BookingRejectRequest | None = None,
    manager: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    settings = get_app_settings(request)
    ip = request.client.host if request.client else None
    booking = await BookingService(db).reject_booking(
        booking_id=booking_id,
        manager=manager,
        settings=settings,
        reason=payload.reason if payload else None,
        ip_address=ip,
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.updated", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.post(
    "/event-requests",
    response_model=EventRequestRead,
    status_code=status.HTTP_201_CREATED,
    responses={400: {"model": ErrorResponse}, 404: {"model": ErrorResponse}},
    summary="Banket zali / tadbir so'rovini yuborish",
)
async def create_event_request(
    payload: EventRequestCreate,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> EventRequestRead:
    phone = normalize_uz_phone(payload.phone)
    req = await BookingService(db).create_event_request(
        space_id=payload.space_id,
        event_type=payload.event_type,
        event_date=payload.event_date,
        guests_count=payload.guests_count,
        name=payload.name,
        phone=phone,
        comment=payload.comment,
    )
    settings = get_app_settings(request)
    await NotificationService(session=db, settings=settings).notify_staff_new_event_request(req)
    await db.commit()
    await _publish_booking_sse(
        request, "event_request.created", req.id, req.space_id, req.status.value
    )
    return EventRequestRead.model_validate(req)


@router.post(
    "/staff/bookings/phone",
    response_model=BookingRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Xodim telefon orqali bron qo'shishi (darhol confirmed)",
)
async def staff_create_phone_booking(
    payload: StaffPhoneBookingRequest,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    phone = normalize_uz_phone(payload.guest_phone)
    booking = await BookingService(db).create_booking(
        space_id=payload.space_id,
        guest_name=payload.guest_name,
        guest_phone=phone,
        start_at=payload.start_at,
        end_at=payload.end_at,
        guests_count=payload.guests_count,
        source=BookingSource.PHONE,
        purpose=payload.purpose,
        comment=payload.comment,
        created_by_staff_id=staff.id,
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.created", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.post(
    "/staff/bookings/walk-in",
    response_model=BookingRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Xodim joyida kelgan mehmonni 1 bosishda band qilishi (status=seated)",
)
async def staff_create_walk_in(
    payload: WalkInBookingRequest,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    booking = await BookingService(db).create_walk_in(
        space_id=payload.space_id,
        staff_user_id=staff.id,
        guests_count=payload.guests_count,
        duration_minutes=payload.duration_minutes,
        guest_name=payload.guest_name,
        guest_phone=payload.guest_phone,
        comment=payload.comment,
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.created", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.patch(
    "/staff/bookings/{booking_id}/reschedule",
    response_model=BookingRead,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Bronni ko'chirish yoki uzaytirish (konflikt tekshiruvi bilan)",
)
async def staff_reschedule_booking(
    booking_id: int,
    payload: BookingRescheduleRequest,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    ip = request.client.host if request.client else None
    booking = await BookingService(db).reschedule_booking(
        booking_id=booking_id,
        staff=staff,
        new_space_id=payload.space_id,
        new_start_at=payload.start_at,
        new_end_at=payload.end_at,
        extend_minutes=payload.extend_minutes,
        ip_address=ip,
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.updated", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.patch(
    "/staff/bookings/{booking_id}/no-show",
    response_model=BookingRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Bronni no_show deb belgilash",
)
async def staff_mark_no_show(
    booking_id: int,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    ip = request.client.host if request.client else None
    booking = await BookingService(db).mark_no_show(
        booking_id=booking_id, staff=staff, ip_address=ip
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.updated", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)


@router.patch(
    "/staff/bookings/{booking_id}/complete",
    response_model=BookingRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Bronni yakunlash (completed)",
)
async def staff_complete_booking(
    booking_id: int,
    request: Request,
    staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> BookingRead:
    ip = request.client.host if request.client else None
    booking = await BookingService(db).complete_booking(
        booking_id=booking_id, staff=staff, ip_address=ip
    )
    await db.commit()
    await _publish_booking_sse(
        request, "booking.updated", booking.id, booking.space_id, booking.status.value
    )
    return BookingRead.from_orm_booking(booking)
