from datetime import date, datetime
from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import BookingConfirmationMode, BookingMode, MediaType, ParkingType, SpaceType


class ParkingAreaRead(BaseModel):
    """Parking zone read schema."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    type: ParkingType
    capacity: int
    price_per_hour_tiyin: int
    location_uz: str
    location_ru: str | None
    location_en: str | None


class ParkingAreaPatchRequest(BaseModel):
    """Admin partial update for parking area capacity and hourly price."""

    capacity: int | None = Field(default=None, ge=0)
    price_per_hour_tiyin: int | None = Field(default=None, ge=0)


class WorkingHoursExceptionCreate(BaseModel):
    """Create or update holiday / closure override by calendar date."""

    date: date
    is_closed: bool = False
    work_start: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    work_end: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    reason_uz: str | None = Field(default=None, max_length=500)
    reason_ru: str | None = Field(default=None, max_length=500)
    reason_en: str | None = Field(default=None, max_length=500)


class WorkingHoursExceptionRead(BaseModel):
    """Serialized working-hours exception row."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    date: date
    is_closed: bool
    work_start: str | None
    work_end: str | None
    reason_uz: str | None
    reason_ru: str | None
    reason_en: str | None


class SpaceMediaRead(BaseModel):
    """Photo/video attached to a space."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    space_id: int
    type: MediaType
    url: str
    poster_url: str | None
    sort_order: int


class SpaceMediaCreateRequest(BaseModel):
    """Attach an uploaded media object to a space."""

    type: MediaType = MediaType.IMAGE
    url: str = Field(min_length=1, max_length=512)
    poster_url: str | None = Field(default=None, max_length=512)
    sort_order: int = 0


class AdminSpaceRead(BaseModel):
    """Full space schema for Admin CMS including inactive & details_pending rooms."""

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


class AdminSpacePatchRequest(BaseModel):
    """Admin partial update to fill missing space details and activate spaces."""

    name_uz: str | None = Field(default=None, min_length=1, max_length=160)
    name_ru: str | None = Field(default=None, max_length=160)
    name_en: str | None = Field(default=None, max_length=160)
    capacity_min: int | None = Field(default=None, gt=0)
    capacity_max: int | None = Field(default=None, gt=0)
    seating: list[str] | None = None
    tv_inch: int | None = Field(default=None, ge=0)
    smart_tv: bool | None = None
    air_conditioning: bool | None = None
    call_button: bool | None = None
    notes_uz: str | None = None
    notes_ru: str | None = None
    notes_en: str | None = None
    price_tiyin: int | None = Field(default=None, ge=0)
    min_order_tiyin: int | None = Field(default=None, ge=0)
    booking_mode: BookingMode | None = None
    pool_units: int | None = Field(default=None, gt=0)
    unit_seats: int | None = Field(default=None, gt=0)
    alcohol_allowed: bool | None = None
    is_active: bool | None = None
    details_pending: bool | None = None
    floor: int | None = Field(default=None, ge=1, le=2)
    sort_order: int | None = None
    svg_shape: dict[str, Any] | None = None


class FloorPlanRead(BaseModel):
    """Per-floor interactive SVG map metadata."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    floor: int
    title_uz: str
    title_ru: str | None
    title_en: str | None
    background_url: str | None
    svg_viewbox: str


class FloorPlanUpsertRequest(BaseModel):
    """Admin create/update per-floor SVG map metadata."""

    title_uz: str = Field(min_length=1, max_length=160)
    title_ru: str | None = Field(default=None, max_length=160)
    title_en: str | None = Field(default=None, max_length=160)
    background_url: str | None = Field(default=None, max_length=512)
    svg_viewbox: str = Field(default="0 0 1200 800", max_length=64)


class SpaceUnitRead(BaseModel):
    """Individual mixed-size table or unit inside a pool hall."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    space_id: int
    label: str
    seats: int
    is_active: bool


class SpaceUnitCreateRequest(BaseModel):
    """Add a table/unit to a space."""

    label: str = Field(min_length=1, max_length=64)
    seats: int = Field(gt=0, le=50)
    is_active: bool = True


class SpaceUnitUpdateRequest(BaseModel):
    """Update or toggle active state of a space table/unit."""

    label: str | None = Field(default=None, min_length=1, max_length=64)
    seats: int | None = Field(default=None, gt=0, le=50)
    is_active: bool | None = None


class MediaPresignRequest(BaseModel):
    """Request presigned S3/MinIO PUT URL for image/video upload."""

    filename: str = Field(min_length=1, max_length=255)
    content_type: Literal["image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm"]
    entity_type: Literal["space", "menu_item", "venue_logo"] = "space"


class MediaPresignResponse(BaseModel):
    """Presigned upload URL and final object URL."""

    upload_url: str
    object_key: str
    public_url: str
    expires_in: int


class VenueSettingsRead(BaseModel):
    """Public venue configuration read schema."""

    model_config = ConfigDict(from_attributes=True)

    name: str
    slogan_uz: str | None
    slogan_ru: str | None
    slogan_en: str | None
    timezone: str
    work_start: str
    work_end: str
    work_days: str
    currency: str
    phones: list[str]
    instagram: str | None
    telegram: list[str]
    lat: Decimal | None
    lng: Decimal | None
    languages: list[str]
    deposit_required: bool
    deposit_percent: int
    cancellation_policy: str | None
    buffer_minutes: int | None
    default_booking_duration_minutes: int
    pending_reminder_minutes: int
    payment_methods: list[str]
    staff_count: int | None
    booking_confirmation_mode: BookingConfirmationMode
    preorder_lead_minutes: int | None
    ramadan_mode: bool
    ramadan_start: date | None
    ramadan_end: date | None
    brand_colors: dict[str, str]
    address_uz: str | None
    address_ru: str | None
    logo_url: str | None
    is_active: bool
    updated_at: datetime
