from datetime import date as date_type
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base, TimestampMixin
from app.models.enums import BookingConfirmationMode, ParkingType
from app.models.types import JSONBType, TextArrayType, pg_enum


class VenueSettings(TimestampMixin, Base):
    """Single-row dynamic venue configuration stored in database."""

    __tablename__ = "venue_settings"
    __table_args__ = (
        CheckConstraint("id = 1", name="venue_settings_single_row"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    slogan_uz: Mapped[str | None] = mapped_column(String(255), nullable=True)
    slogan_ru: Mapped[str | None] = mapped_column(String(255), nullable=True)
    slogan_en: Mapped[str | None] = mapped_column(String(255), nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), nullable=False, default="Asia/Tashkent")
    work_start: Mapped[str] = mapped_column(String(5), nullable=False, default="07:00")
    work_end: Mapped[str] = mapped_column(String(5), nullable=False, default="23:00")
    work_days: Mapped[str] = mapped_column(String(64), nullable=False, default="daily")
    currency: Mapped[str] = mapped_column(String(8), nullable=False, default="UZS")

    phones: Mapped[list[str]] = mapped_column(JSONBType, nullable=False, default=list)
    instagram: Mapped[str | None] = mapped_column(String(255), nullable=True)
    telegram: Mapped[list[str]] = mapped_column(JSONBType, nullable=False, default=list)
    lat: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    lng: Mapped[Decimal | None] = mapped_column(Numeric(9, 6), nullable=True)
    languages: Mapped[list[str]] = mapped_column(
        JSONBType,
        nullable=False,
        default=lambda: ["uz", "ru", "en"],
    )

    deposit_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    deposit_percent: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cancellation_policy: Mapped[str | None] = mapped_column(Text, nullable=True)
    buffer_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    default_booking_duration_minutes: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=120,
    )
    pending_reminder_minutes: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=10,
    )
    payment_methods: Mapped[list[str]] = mapped_column(
        TextArrayType,
        nullable=False,
        default=lambda: ["cash", "card_terminal", "click_pass", "card_transfer"],
    )
    staff_count: Mapped[int | None] = mapped_column(Integer, nullable=True)

    booking_confirmation_mode: Mapped[BookingConfirmationMode] = mapped_column(
        pg_enum(BookingConfirmationMode, "booking_confirmation_mode_enum"),
        nullable=False,
        default=BookingConfirmationMode.MANUAL,
    )
    preorder_lead_minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    ramadan_mode: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    ramadan_start: Mapped[date_type | None] = mapped_column(Date, nullable=True)
    ramadan_end: Mapped[date_type | None] = mapped_column(Date, nullable=True)

    brand_colors: Mapped[dict[str, str]] = mapped_column(
        JSONBType,
        nullable=False,
        default=lambda: {
            "primary": "#1E4D3B",
            "accent": "#C98A3E",
            "surface": "#FAF7F2",
        },
    )
    address_uz: Mapped[str | None] = mapped_column(String(255), nullable=True)
    address_ru: Mapped[str | None] = mapped_column(String(255), nullable=True)
    logo_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class ParkingArea(TimestampMixin, Base):
    """Parking zones available around the venue."""

    __tablename__ = "parking_areas"
    __table_args__ = (
        UniqueConstraint("type", "location_uz", name="uq_parking_areas_type_location_uz"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    type: Mapped[ParkingType] = mapped_column(
        pg_enum(ParkingType, "parking_type_enum"),
        nullable=False,
    )
    capacity: Mapped[int] = mapped_column(Integer, nullable=False)
    price_per_hour_tiyin: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    location_uz: Mapped[str] = mapped_column(String(255), nullable=False)
    location_ru: Mapped[str | None] = mapped_column(String(255), nullable=True)
    location_en: Mapped[str | None] = mapped_column(String(255), nullable=True)


class WorkingHoursException(TimestampMixin, Base):
    """Holiday, closure, or reduced-hours overrides by calendar date (Asia/Tashkent)."""

    __tablename__ = "working_hours_exceptions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    date: Mapped[date_type] = mapped_column(Date, unique=True, nullable=False)
    is_closed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    work_start: Mapped[str | None] = mapped_column(String(5), nullable=True)
    work_end: Mapped[str | None] = mapped_column(String(5), nullable=True)
    reason_uz: Mapped[str | None] = mapped_column(Text, nullable=True)
    reason_ru: Mapped[str | None] = mapped_column(Text, nullable=True)
    reason_en: Mapped[str | None] = mapped_column(Text, nullable=True)
