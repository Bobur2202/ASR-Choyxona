from datetime import date as date_type
from typing import Any

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.dependencies.auth import get_optional_user
from app.models.enums import BookingMode, MenuUnit, SpaceType
from app.models.menu import Category, MenuItem
from app.models.space import FloorPlan, Space
from app.models.user import User
from app.schemas.booking import SpaceAvailabilityRead
from app.schemas.common import ErrorResponse
from app.schemas.venue import FloorPlanRead, SpaceMediaRead
from app.services.booking_service import BookingService

router = APIRouter(tags=["Public Catalog"])


class PublicSpaceRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    type: SpaceType
    name_uz: str
    name_ru: str | None
    name_en: str | None
    capacity_min: int | None
    capacity_max: int | None
    seating: list[str] | None
    tv_inch: int | None
    smart_tv: bool
    air_conditioning: bool | None
    call_button: bool | None
    notes_uz: str | None
    notes_ru: str | None
    notes_en: str | None
    price_tiyin: int | None
    min_order_tiyin: int | None
    booking_mode: BookingMode
    pool_units: int | None
    unit_seats: int | None
    alcohol_allowed: bool | None
    is_active: bool
    details_pending: bool
    floor: int | None = None
    sort_order: int
    svg_shape: dict[str, Any] | None
    media: list[SpaceMediaRead] = Field(default_factory=list)


class PublicMenuVariantRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    label: str
    price_tiyin: int


class PublicMenuItemRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name_uz: str
    name_ru: str | None
    name_en: str | None
    unit: MenuUnit
    unit_label: str | None
    price_tiyin: int | None
    price_on_request: bool
    price_display_label: str | None = None
    requires_preorder: bool
    in_stock: bool
    is_popular: bool
    image_url: str | None = None
    variants: list[PublicMenuVariantRead]

    @classmethod
    def from_orm_item(cls, item: MenuItem) -> "PublicMenuItemRead":
        return cls(
            id=item.id,
            code=item.code,
            name_uz=item.name_uz,
            name_ru=item.name_ru,
            name_en=item.name_en,
            unit=item.unit,
            unit_label=item.unit_label,
            price_tiyin=item.price_tiyin,
            price_on_request=item.price_on_request,
            price_display_label="Narxi so'rov bo'yicha" if item.price_on_request else None,
            requires_preorder=item.requires_preorder,
            in_stock=item.in_stock,
            is_popular=item.is_popular,
            image_url=item.image_url,
            variants=[PublicMenuVariantRead.model_validate(v) for v in item.variants],
        )


class PublicCategoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    code: str
    name_uz: str
    name_ru: str | None
    name_en: str | None
    items: list[PublicMenuItemRead]


@router.get(
    "/spaces",
    response_model=list[PublicSpaceRead],
    summary="Faol joylarni mehmon rejimida ko'rish (login talab qilinmaydi)",
)
async def list_public_spaces(
    _guest_or_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[PublicSpaceRead]:
    stmt = (
        select(Space)
        .options(selectinload(Space.media))
        .where(Space.is_active.is_(True))
        .order_by(Space.sort_order.asc(), Space.id.asc())
    )
    spaces = (await db.execute(stmt)).scalars().all()
    return [PublicSpaceRead.model_validate(s) for s in spaces]


@router.get(
    "/floor-plans",
    response_model=list[FloorPlanRead],
    summary="Qavatlar bo'yicha SVG xarita rejalari",
)
async def list_floor_plans(
    _guest_or_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[FloorPlanRead]:
    rows = (
        await db.execute(select(FloorPlan).order_by(FloorPlan.floor.asc()))
    ).scalars().all()
    return [FloorPlanRead.model_validate(r) for r in rows]


@router.get(
    "/spaces/availability",
    response_model=list[SpaceAvailabilityRead],
    responses={404: {"model": ErrorResponse}},
    summary="Faol joylar va 30 daqiqalik bo'sh slotlarni tekshirish",
)
async def check_spaces_availability(
    date: date_type = Query(...),
    time: str | None = Query(default=None, pattern=r"^\d{2}:\d{2}$"),
    guests: int | None = Query(default=None, gt=0),
    seating: str | None = Query(default=None),
    vip: bool | None = Query(default=None),
    tv: bool | None = Query(default=None),
    ac: bool | None = Query(default=None),
    _guest_or_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[SpaceAvailabilityRead]:
    service = BookingService(db)
    return await service.get_availability(
        target_date=date,
        time_str=time,
        guests=guests,
        seating=seating,
        vip=vip,
        tv=tv,
        ac=ac,
    )


@router.get(
    "/menu",
    response_model=list[PublicCategoryRead],
    summary="Menyuni mehmon rejimida ko'rish (login talab qilinmaydi)",
)
async def list_public_menu(
    _guest_or_user: User | None = Depends(get_optional_user),
    db: AsyncSession = Depends(get_db),
) -> list[PublicCategoryRead]:
    stmt = (
        select(Category)
        .options(selectinload(Category.items).selectinload(MenuItem.variants))
        .order_by(Category.sort_order.asc())
    )
    categories = (await db.execute(stmt)).scalars().all()
    return [
        PublicCategoryRead(
            id=c.id,
            code=c.code,
            name_uz=c.name_uz,
            name_ru=c.name_ru,
            name_en=c.name_en,
            items=[
                PublicMenuItemRead.from_orm_item(item)
                for item in c.items
                if item.in_stock
            ],
        )
        for c in categories
    ]
