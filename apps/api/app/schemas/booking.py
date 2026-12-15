from datetime import date as date_type
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import (
    BookingMode,
    BookingPurpose,
    BookingSource,
    BookingStatus,
    EventRequestStatus,
    SpaceType,
)


class AvailabilitySlot(BaseModel):
    """Single 30-minute step availability slot in Asia/Tashkent."""

    start_at: datetime
    end_at: datetime
    floor: int | None = None
    available: bool
    remaining_units: int | None = None


class SpaceAvailabilityRead(BaseModel):
    """Active space paired with availability status and 30-minute slots."""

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
    price_tiyin: int | None
    min_order_tiyin: int | None
    booking_mode: BookingMode
    pool_units: int | None
    unit_seats: int | None
    alcohol_allowed: bool | None
    floor: int | None = None
    available: bool
    bookable: bool = True
    requires_event_request: bool = False
    is_closed: bool = False
    slots: list[AvailabilitySlot] = Field(default_factory=list)


class BookingCreateRequest(BaseModel):
    """Client booking request payload (status starts as pending)."""

    space_id: int
    start_at: datetime
    end_at: datetime | None = None
    guests_count: int = Field(gt=0)
    purpose: BookingPurpose = BookingPurpose.REGULAR
    comment: str | None = Field(default=None, max_length=1000)


class StaffPhoneBookingRequest(BaseModel):
    """Staff phone booking payload (immediately confirmed)."""

    space_id: int
    guest_name: str = Field(min_length=1, max_length=160)
    guest_phone: str = Field(min_length=9, max_length=32)
    start_at: datetime
    end_at: datetime | None = None
    guests_count: int = Field(gt=0)
    purpose: BookingPurpose = BookingPurpose.REGULAR
    comment: str | None = Field(default=None, max_length=1000)


class WalkInBookingRequest(BaseModel):
    """One-tap staff walk-in occupancy payload (immediately seated)."""

    space_id: int
    guests_count: int = Field(gt=0)
    duration_minutes: int | None = Field(default=None, gt=0, le=720)
    guest_name: str = Field(default="Walk-in mehmon", max_length=160)
    guest_phone: str = Field(default="-", max_length=32)
    comment: str | None = Field(default=None, max_length=1000)


class BookingRescheduleRequest(BaseModel):
    """Move or extend an existing booking with conflict re-validation."""

    space_id: int | None = None
    start_at: datetime | None = None
    end_at: datetime | None = None
    extend_minutes: int | None = Field(default=None, gt=0, le=720)


class BookingRejectRequest(BaseModel):
    """Optional manager/owner rejection reason."""

    reason: str | None = Field(default=None, max_length=500)


class BookingRead(BaseModel):
    """Serialized reservation record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    space_id: int
    user_id: int | None
    guest_name: str
    guest_phone: str
    start_at: datetime
    end_at: datetime
    guests_count: int
    units_needed: int | None
    status: BookingStatus
    source: BookingSource
    purpose: BookingPurpose
    is_exclusive: bool
    comment: str | None
    created_by_staff_id: int | None
    created_at: datetime

    @classmethod
    def from_orm_booking(cls, booking: Any) -> "BookingRead":
        return cls(
            id=booking.id,
            space_id=booking.space_id,
            user_id=booking.user_id,
            guest_name=booking.guest_name,
            guest_phone=booking.guest_phone,
            start_at=booking.during.start_utc,
            end_at=booking.during.end_utc,
            guests_count=booking.guests_count,
            units_needed=booking.units_needed,
            status=booking.status,
            source=booking.source,
            purpose=booking.purpose,
            is_exclusive=booking.is_exclusive,
            comment=booking.comment,
            created_by_staff_id=booking.created_by_staff_id,
            created_at=booking.created_at,
        )


class EventRequestCreate(BaseModel):
    """Banquet / custom event inquiry payload."""

    space_id: int | None = None
    event_type: str = Field(min_length=2, max_length=120)
    event_date: date_type
    guests_count: int = Field(gt=0)
    name: str = Field(min_length=1, max_length=160)
    phone: str = Field(min_length=9, max_length=32)
    comment: str | None = Field(default=None, max_length=2000)


class EventRequestRead(BaseModel):
    """Serialized banquet / event inquiry."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    space_id: int | None
    event_type: str
    event_date: date_type
    guests_count: int
    name: str
    phone: str
    comment: str | None
    status: EventRequestStatus
    quote_tiyin: int | None
    created_at: datetime


class EventRequestAdminPatchRequest(BaseModel):
    """Manager/owner update for event request status or quote."""

    status: EventRequestStatus | None = None
    quote_tiyin: int | None = Field(default=None, ge=0)
