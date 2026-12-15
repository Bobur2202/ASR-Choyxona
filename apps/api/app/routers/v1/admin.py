import re
from datetime import date as date_type
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.core.exceptions import ConflictException, NotFoundException
from app.core.s3_presign import generate_presigned_put_url
from app.core.sse import SseEventBus
from app.dependencies.auth import (
    get_app_settings,
    require_admin,
    require_owner,
    require_staff,
)
from app.models.booking import EventRequest
from app.models.enums import BookingConfirmationMode
from app.models.menu import MenuItemVariant
from app.models.space import FloorPlan, Space, SpaceMedia, SpaceUnit
from app.models.user import User
from app.models.venue import ParkingArea, VenueSettings, WorkingHoursException
from app.repositories.user_repository import UserRepository
from app.schemas.auth import AuditLogRead, UserRead, UserRoleUpdateRequest
from app.schemas.booking import EventRequestAdminPatchRequest, EventRequestRead
from app.schemas.common import ErrorResponse
from app.schemas.order import MenuVariantAdminPatch
from app.schemas.venue import (
    AdminSpacePatchRequest,
    AdminSpaceRead,
    FloorPlanRead,
    FloorPlanUpsertRequest,
    MediaPresignRequest,
    MediaPresignResponse,
    ParkingAreaPatchRequest,
    ParkingAreaRead,
    SpaceMediaCreateRequest,
    SpaceMediaRead,
    SpaceUnitCreateRequest,
    SpaceUnitRead,
    SpaceUnitUpdateRequest,
    VenueSettingsRead,
    WorkingHoursExceptionCreate,
    WorkingHoursExceptionRead,
)
from app.services.audit_service import AuditService
from app.services.auth_service import AuthService

router = APIRouter(prefix="/admin", tags=["Admin & Staff"])


def _json_safe(value: object) -> object:
    if isinstance(value, date_type):
        return value.isoformat()
    if hasattr(value, "value"):
        return value.value
    return value


async def _publish_sse(
    request: Request, channels: list[str], event: str, data: dict[str, object]
) -> None:
    sse_bus = getattr(request.app.state, "sse_bus", None)
    if isinstance(sse_bus, SseEventBus):
        await sse_bus.publish(channels=channels, event=event, data=data)


class AdminVenuePatchRequest(BaseModel):
    """Partial admin update for venue_settings with full audit trail."""

    work_start: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    work_end: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    buffer_minutes: int | None = Field(default=None, ge=0, le=240)
    default_booking_duration_minutes: int | None = Field(default=None, ge=30, le=720)
    pending_reminder_minutes: int | None = Field(default=None, ge=1, le=240)
    cancellation_policy: str | None = None
    ramadan_mode: bool | None = None
    ramadan_start: date_type | None = None
    ramadan_end: date_type | None = None
    preorder_lead_minutes: int | None = Field(default=None, ge=0, le=1440)
    booking_confirmation_mode: BookingConfirmationMode | None = None
    phones: list[str] | None = None
    payment_methods: list[str] | None = None
    logo_url: str | None = Field(default=None, max_length=512)
    is_active: bool | None = None


@router.get(
    "/users",
    response_model=list[UserRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Foydalanuvchilar ro'yxati (manager/owner)",
)
async def list_users(
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[UserRead]:
    users = await UserRepository(db).list_users(limit=limit, offset=offset)
    return [UserRead.model_validate(u) for u in users]


@router.patch(
    "/users/{user_id}/role",
    response_model=UserRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Foydalanuvchi rolini o'zgartirish (faqat owner)",
)
async def update_user_role(
    user_id: int,
    payload: UserRoleUpdateRequest,
    request: Request,
    owner: User = Depends(require_owner),
    db: AsyncSession = Depends(get_db),
) -> UserRead:
    settings = get_app_settings(request)
    service = AuthService(
        session=db,
        redis=request.app.state.redis,
        settings=settings,
    )
    client_ip = request.client.host if request.client else None
    updated = await service.update_user_role(
        target_user_id=user_id,
        new_role=payload.role,
        actor=owner,
        ip_address=client_ip,
    )
    await db.commit()
    return UserRead.model_validate(updated)


@router.get(
    "/audit-logs",
    response_model=list[AuditLogRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Admin o'zgarishlari tarixi (audit_log)",
)
async def list_audit_logs(
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[AuditLogRead]:
    logs = await AuditService(db).list_logs(limit=limit, offset=offset)
    return [AuditLogRead.model_validate(item) for item in logs]


@router.patch(
    "/venue",
    response_model=VenueSettingsRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Choyxona sozlamalarini admin yangilashi (audit_log yoziladi)",
)
async def update_venue_settings(
    payload: AdminVenuePatchRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> VenueSettingsRead:
    venue = (
        await db.execute(select(VenueSettings).where(VenueSettings.id == 1))
    ).scalar_one_or_none()
    if venue is None:
        raise NotFoundException(
            code="VENUE_NOT_CONFIGURED",
            message="Choyxona sozlamalari topilmadi.",
        )

    updates = payload.model_dump(exclude_unset=True)
    old_values = {k: _json_safe(getattr(venue, k)) for k in updates}
    new_values = {k: _json_safe(v) for k, v in updates.items()}
    for key, value in updates.items():
        setattr(venue, key, value)
    await db.flush()

    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="venue_settings.updated",
        entity_type="venue_settings",
        entity_id=venue.id,
        old_values=old_values,
        new_values=new_values,
        ip_address=client_ip,
    )
    await db.commit()
    await db.refresh(venue)
    await _publish_sse(request, ["admin"], "venue.updated", {"updated_keys": list(updates.keys())})
    return VenueSettingsRead.model_validate(venue)


@router.get(
    "/spaces",
    response_model=list[AdminSpaceRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Admin uchun barcha joylar (details_pending va nofaollar ham)",
)
async def list_admin_spaces(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[AdminSpaceRead]:
    stmt = (
        select(Space)
        .options(selectinload(Space.media))
        .order_by(Space.sort_order.asc(), Space.id.asc())
    )
    spaces = (await db.execute(stmt)).scalars().all()
    return [AdminSpaceRead.model_validate(s) for s in spaces]


@router.patch(
    "/spaces/{space_id}",
    response_model=AdminSpaceRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Joy ma'lumotlarini to'ldirish, details_pending ni olib tashlash va faollashtirish",
)
async def update_admin_space(
    space_id: int,
    payload: AdminSpacePatchRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> AdminSpaceRead:
    stmt = select(Space).options(selectinload(Space.media)).where(Space.id == space_id)
    space = (await db.execute(stmt)).scalar_one_or_none()
    if space is None:
        raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi.")

    updates = payload.model_dump(exclude_unset=True)
    old_values = {k: _json_safe(getattr(space, k)) for k in updates}
    new_values = {k: _json_safe(v) for k, v in updates.items()}
    for key, value in updates.items():
        setattr(space, key, value)
    await db.flush()

    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="space.updated",
        entity_type="space",
        entity_id=space.id,
        old_values=old_values,
        new_values=new_values,
        ip_address=client_ip,
    )
    await db.commit()
    space = (
        await db.execute(
            select(Space).options(selectinload(Space.media)).where(Space.id == space_id)
        )
    ).scalar_one()
    await _publish_sse(
        request,
        ["admin", "menu"],
        "space.updated",
        {
            "space_id": space.id,
            "is_active": space.is_active,
            "details_pending": space.details_pending,
        },
    )
    return AdminSpaceRead.model_validate(space)


@router.post(
    "/media/presign",
    response_model=MediaPresignResponse,
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="S3/MinIO ga rasm yoki video yuklash uchun presigned URL yaratish",
)
async def create_media_presign(
    payload: MediaPresignRequest,
    request: Request,
    _admin: User = Depends(require_admin),
) -> MediaPresignResponse:
    settings = get_app_settings(request)
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", Path(payload.filename).name) or "upload.webp"
    object_key = f"uploads/{payload.entity_type}/{uuid4().hex[:12]}_{safe_name}"
    expires_in = 300
    upload_url, public_url = generate_presigned_put_url(
        endpoint_url=settings.s3_public_endpoint_url or settings.s3_endpoint_url,
        access_key=settings.s3_access_key,
        secret_key=settings.s3_secret_key,
        region=settings.s3_region,
        bucket=settings.s3_bucket_name,
        object_key=object_key,
        content_type=payload.content_type,
        expires_seconds=expires_in,
    )
    return MediaPresignResponse(
        upload_url=upload_url,
        object_key=object_key,
        public_url=public_url,
        expires_in=expires_in,
    )


@router.post(
    "/spaces/{space_id}/media",
    response_model=SpaceMediaRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Yuklangan media faylni joyga biriktirish",
)
async def attach_space_media(
    space_id: int,
    payload: SpaceMediaCreateRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SpaceMediaRead:
    space = (await db.execute(select(Space).where(Space.id == space_id))).scalar_one_or_none()
    if space is None:
        raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi.")
    asset = SpaceMedia(
        space_id=space.id,
        type=payload.type,
        url=payload.url,
        poster_url=payload.poster_url,
        sort_order=payload.sort_order,
    )
    db.add(asset)
    await db.flush()
    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="space_media.attached",
        entity_type="space",
        entity_id=space.id,
        old_values=None,
        new_values={"media_id": asset.id, "url": asset.url, "type": asset.type.value},
        ip_address=client_ip,
    )
    await db.commit()
    return SpaceMediaRead.model_validate(asset)


@router.delete(
    "/spaces/{space_id}/media/{media_id}",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Joy media faylini o'chirish",
)
async def delete_space_media(
    space_id: int,
    media_id: int,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    asset = (
        await db.execute(
            select(SpaceMedia).where(SpaceMedia.id == media_id, SpaceMedia.space_id == space_id)
        )
    ).scalar_one_or_none()
    if asset is None:
        raise NotFoundException(code="MEDIA_NOT_FOUND", message="Media fayl topilmadi.")
    old_url = asset.url
    await db.delete(asset)
    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="space_media.deleted",
        entity_type="space",
        entity_id=space_id,
        old_values={"media_id": media_id, "url": old_url},
        new_values=None,
        ip_address=client_ip,
    )
    await db.commit()
    return {"deleted": True, "media_id": media_id}


@router.get(
    "/working-hours-exceptions",
    response_model=list[WorkingHoursExceptionRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Bayram va yopiq kunlar ro'yxati",
)
async def list_working_hours_exceptions(
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[WorkingHoursExceptionRead]:
    rows = (
        (await db.execute(select(WorkingHoursException).order_by(WorkingHoursException.date.asc())))
        .scalars()
        .all()
    )
    return [WorkingHoursExceptionRead.model_validate(r) for r in rows]


@router.post(
    "/working-hours-exceptions",
    response_model=WorkingHoursExceptionRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Bayram yoki yopiq kun qo'shish",
)
async def create_working_hours_exception(
    payload: WorkingHoursExceptionCreate,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> WorkingHoursExceptionRead:
    existing = (
        await db.execute(
            select(WorkingHoursException).where(WorkingHoursException.date == payload.date)
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ConflictException(
            code="EXCEPTION_DATE_EXISTS",
            message="Bu sana uchun ish vaqti istisnosi allaqachon mavjud.",
        )
    row = WorkingHoursException(**payload.model_dump())
    db.add(row)
    await db.flush()
    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="working_hours_exception.created",
        entity_type="working_hours_exception",
        entity_id=row.id,
        old_values=None,
        new_values={
            "date": row.date.isoformat(),
            "is_closed": row.is_closed,
            "work_start": row.work_start,
            "work_end": row.work_end,
        },
        ip_address=client_ip,
    )
    await db.commit()
    return WorkingHoursExceptionRead.model_validate(row)


@router.delete(
    "/working-hours-exceptions/{exception_id}",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Bayram/yopiq kun istisnosini o'chirish",
)
async def delete_working_hours_exception(
    exception_id: int,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    row = (
        await db.execute(
            select(WorkingHoursException).where(WorkingHoursException.id == exception_id)
        )
    ).scalar_one_or_none()
    if row is None:
        raise NotFoundException(code="EXCEPTION_NOT_FOUND", message="Istisno topilmadi.")
    old_date = row.date.isoformat()
    await db.delete(row)
    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="working_hours_exception.deleted",
        entity_type="working_hours_exception",
        entity_id=exception_id,
        old_values={"date": old_date},
        new_values=None,
        ip_address=client_ip,
    )
    await db.commit()
    return {"deleted": True, "id": exception_id}


@router.patch(
    "/parking/{area_id}",
    response_model=ParkingAreaRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Parkovka sig'imi va soatlik narxini yangilash",
)
async def update_parking_area(
    area_id: int,
    payload: ParkingAreaPatchRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> ParkingAreaRead:
    area = (
        await db.execute(select(ParkingArea).where(ParkingArea.id == area_id))
    ).scalar_one_or_none()
    if area is None:
        raise NotFoundException(code="PARKING_NOT_FOUND", message="Parkovka hududi topilmadi.")
    updates = payload.model_dump(exclude_unset=True)
    old_values = {k: getattr(area, k) for k in updates}
    for key, value in updates.items():
        setattr(area, key, value)
    await db.flush()
    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="parking_area.updated",
        entity_type="parking_area",
        entity_id=area.id,
        old_values=old_values,
        new_values=updates,
        ip_address=client_ip,
    )
    await db.commit()
    return ParkingAreaRead.model_validate(area)


@router.get(
    "/event-requests",
    response_model=list[EventRequestRead],
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Tadbir va banket so'rovlari ro'yxati",
)
async def list_event_requests(
    _staff: User = Depends(require_staff),
    db: AsyncSession = Depends(get_db),
) -> list[EventRequestRead]:
    rows = (
        (await db.execute(select(EventRequest).order_by(EventRequest.created_at.desc())))
        .scalars()
        .all()
    )
    return [EventRequestRead.model_validate(r) for r in rows]


@router.patch(
    "/event-requests/{event_id}",
    response_model=EventRequestRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Tadbir so'rovi holati yoki narxini yangilash",
)
async def update_event_request(
    event_id: int,
    payload: EventRequestAdminPatchRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> EventRequestRead:
    req = (
        await db.execute(select(EventRequest).where(EventRequest.id == event_id))
    ).scalar_one_or_none()
    if req is None:
        raise NotFoundException(code="EVENT_REQUEST_NOT_FOUND", message="Tadbir so'rovi topilmadi.")
    updates = payload.model_dump(exclude_unset=True)
    old_values = {k: _json_safe(getattr(req, k)) for k in updates}
    new_values = {k: _json_safe(v) for k, v in updates.items()}
    for key, value in updates.items():
        setattr(req, key, value)
    await db.flush()
    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="event_request.updated",
        entity_type="event_request",
        entity_id=req.id,
        old_values=old_values,
        new_values=new_values,
        ip_address=client_ip,
    )
    await db.commit()
    await _publish_sse(
        request,
        ["admin"],
        "event_request.updated",
        {"event_request_id": req.id, "status": req.status.value},
    )
    return EventRequestRead.model_validate(req)


@router.patch(
    "/menu/variants/{variant_id}",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Taom varianti narxini/nomini yangilash",
)
async def update_menu_variant(
    variant_id: int,
    payload: MenuVariantAdminPatch,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    variant = (
        await db.execute(select(MenuItemVariant).where(MenuItemVariant.id == variant_id))
    ).scalar_one_or_none()
    if variant is None:
        raise NotFoundException(code="VARIANT_NOT_FOUND", message="Taom varianti topilmadi.")
    updates = payload.model_dump(exclude_unset=True)
    old_values = {k: getattr(variant, k) for k in updates}
    for key, value in updates.items():
        setattr(variant, key, value)
    await db.flush()
    client_ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="menu_variant.updated",
        entity_type="menu_item_variant",
        entity_id=variant.id,
        old_values=old_values,
        new_values=updates,
        ip_address=client_ip,
    )
    await db.commit()
    await _publish_sse(request, ["menu", "admin"], "menu.updated", {"variant_id": variant.id})
    return {
        "id": variant.id,
        "item_id": variant.item_id,
        "label": variant.label,
        "price_tiyin": variant.price_tiyin,
    }


@router.put(
    "/floor-plans/{floor}",
    response_model=FloorPlanRead,
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Qavat xarita rejasini (1-qavat / 2-qavat) saqlash",
)
async def upsert_floor_plan(
    floor: int,
    payload: FloorPlanUpsertRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> FloorPlanRead:
    plan = (
        await db.execute(select(FloorPlan).where(FloorPlan.floor == floor))
    ).scalar_one_or_none()
    if plan is None:
        plan = FloorPlan(
            floor=floor,
            title_uz=payload.title_uz,
            title_ru=payload.title_ru,
            title_en=payload.title_en,
            background_url=payload.background_url,
            svg_viewbox=payload.svg_viewbox,
        )
        db.add(plan)
        old_values = None
    else:
        old_values = {
            "title_uz": plan.title_uz,
            "background_url": plan.background_url,
            "svg_viewbox": plan.svg_viewbox,
        }
        plan.title_uz = payload.title_uz
        plan.title_ru = payload.title_ru
        plan.title_en = payload.title_en
        plan.background_url = payload.background_url
        plan.svg_viewbox = payload.svg_viewbox
    await db.flush()
    ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="floor_plan.upserted",
        entity_type="floor_plan",
        entity_id=plan.id,
        old_values=old_values,
        new_values={"floor": floor, "title_uz": plan.title_uz, "svg_viewbox": plan.svg_viewbox},
        ip_address=ip,
    )
    await db.commit()
    return FloorPlanRead.model_validate(plan)


@router.get(
    "/spaces/{space_id}/units",
    response_model=list[SpaceUnitRead],
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Joy ichidagi individual stollar (space_units) ro'yxati",
)
async def list_space_units(
    space_id: int,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> list[SpaceUnitRead]:
    space = (await db.execute(select(Space).where(Space.id == space_id))).scalar_one_or_none()
    if space is None:
        raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi.")
    rows = (
        await db.execute(
            select(SpaceUnit)
            .where(SpaceUnit.space_id == space_id)
            .order_by(SpaceUnit.seats.asc(), SpaceUnit.id.asc())
        )
    ).scalars().all()
    return [SpaceUnitRead.model_validate(u) for u in rows]


@router.post(
    "/spaces/{space_id}/units",
    response_model=SpaceUnitRead,
    status_code=status.HTTP_201_CREATED,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
        409: {"model": ErrorResponse},
    },
    summary="Joy ichiga stol/unit qo'shish (pool rejimi uchun)",
)
async def create_space_unit(
    space_id: int,
    payload: SpaceUnitCreateRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SpaceUnitRead:
    space = (await db.execute(select(Space).where(Space.id == space_id))).scalar_one_or_none()
    if space is None:
        raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi.")
    existing = (
        await db.execute(
            select(SpaceUnit).where(
                SpaceUnit.space_id == space_id, SpaceUnit.label == payload.label
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ConflictException(
            code="UNIT_LABEL_EXISTS",
            message="Bu joyda bunday nomli stol allaqachon mavjud.",
        )
    unit = SpaceUnit(
        space_id=space_id,
        label=payload.label,
        seats=payload.seats,
        is_active=payload.is_active,
    )
    db.add(unit)
    await db.flush()
    ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="space_unit.created",
        entity_type="space",
        entity_id=space_id,
        old_values=None,
        new_values={"unit_id": unit.id, "label": unit.label, "seats": unit.seats},
        ip_address=ip,
    )
    await db.commit()
    return SpaceUnitRead.model_validate(unit)


@router.patch(
    "/spaces/{space_id}/units/{unit_id}",
    response_model=SpaceUnitRead,
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Joy ichidagi stol/unit ni yangilash yoki faollashtirish",
)
async def update_space_unit(
    space_id: int,
    unit_id: int,
    payload: SpaceUnitUpdateRequest,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> SpaceUnitRead:
    unit = (
        await db.execute(
            select(SpaceUnit).where(SpaceUnit.id == unit_id, SpaceUnit.space_id == space_id)
        )
    ).scalar_one_or_none()
    if unit is None:
        raise NotFoundException(code="SPACE_UNIT_NOT_FOUND", message="Stol topilmadi.")
    updates = payload.model_dump(exclude_unset=True)
    old_values = {k: _json_safe(getattr(unit, k)) for k in updates}
    new_values = {k: _json_safe(v) for k, v in updates.items()}
    for key, value in updates.items():
        setattr(unit, key, value)
    await db.flush()
    ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="space_unit.updated",
        entity_type="space",
        entity_id=space_id,
        old_values=old_values,
        new_values={"unit_id": unit.id, **new_values},
        ip_address=ip,
    )
    await db.commit()
    await db.refresh(unit)
    return SpaceUnitRead.model_validate(unit)


@router.delete(
    "/spaces/{space_id}/units/{unit_id}",
    responses={
        401: {"model": ErrorResponse},
        403: {"model": ErrorResponse},
        404: {"model": ErrorResponse},
    },
    summary="Joy ichidagi stol/unit ni o'chirish",
)
async def delete_space_unit(
    space_id: int,
    unit_id: int,
    request: Request,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    unit = (
        await db.execute(
            select(SpaceUnit).where(SpaceUnit.id == unit_id, SpaceUnit.space_id == space_id)
        )
    ).scalar_one_or_none()
    if unit is None:
        raise NotFoundException(code="SPACE_UNIT_NOT_FOUND", message="Stol topilmadi.")
    old_label = unit.label
    await db.delete(unit)
    ip = request.client.host if request.client else None
    await AuditService(db).log_action(
        actor_user_id=admin.id,
        action="space_unit.deleted",
        entity_type="space",
        entity_id=space_id,
        old_values={"unit_id": unit_id, "label": old_label},
        new_values=None,
        ip_address=ip,
    )
    await db.commit()
    return {"deleted": True, "id": unit_id}


@router.get(
    "/staff/ping",
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Xodimlar (waiter/kitchen/manager/owner) ruxsati tekshiruvi",
)
async def staff_ping(staff: User = Depends(require_staff)) -> dict[str, object]:
    return {
        "ok": True,
        "user_id": staff.id,
        "role": staff.role.value,
    }
