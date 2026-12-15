from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TimestampMixin
from app.models.enums import BookingMode, MediaType, SpaceType
from app.models.types import JSONBType, TextArrayType, TimeRange, TstzRangeType, pg_enum

if TYPE_CHECKING:
    from app.models.booking import Booking, EventRequest
    from app.models.order import Order, TableSession
    from app.models.user import User


class Space(TimestampMixin, Base):
    """Bookable rooms, VIP suites, banquet halls, general halls, and sori halls."""

    __tablename__ = "spaces"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    type: Mapped[SpaceType] = mapped_column(
        pg_enum(SpaceType, "space_type_enum"),
        nullable=False,
    )
    name_uz: Mapped[str] = mapped_column(String(160), nullable=False)
    name_ru: Mapped[str | None] = mapped_column(String(160), nullable=True)
    name_en: Mapped[str | None] = mapped_column(String(160), nullable=True)

    capacity_min: Mapped[int | None] = mapped_column(Integer, nullable=True)
    capacity_max: Mapped[int | None] = mapped_column(Integer, nullable=True)
    seating: Mapped[list[str] | None] = mapped_column(TextArrayType, nullable=True)
    tv_inch: Mapped[int | None] = mapped_column(Integer, nullable=True)
    smart_tv: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    air_conditioning: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    call_button: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    notes_uz: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes_ru: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes_en: Mapped[str | None] = mapped_column(Text, nullable=True)

    price_tiyin: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    min_order_tiyin: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    booking_mode: Mapped[BookingMode] = mapped_column(
        pg_enum(BookingMode, "booking_mode_enum"),
        nullable=False,
        default=BookingMode.EXCLUSIVE,
    )
    pool_units: Mapped[int | None] = mapped_column(Integer, nullable=True)
    unit_seats: Mapped[int | None] = mapped_column(Integer, nullable=True)
    alcohol_allowed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    details_pending: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    floor: Mapped[int | None] = mapped_column(SmallInteger, nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    qr_version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    svg_shape: Mapped[dict[str, Any] | None] = mapped_column(JSONBType, nullable=True)

    media: Mapped[list["SpaceMedia"]] = relationship(
        back_populates="space",
        cascade="all, delete-orphan",
        order_by="SpaceMedia.sort_order",
    )
    blocks: Mapped[list["SpaceBlock"]] = relationship(
        back_populates="space",
        cascade="all, delete-orphan",
    )
    units: Mapped[list["SpaceUnit"]] = relationship(
        back_populates="space",
        cascade="all, delete-orphan",
        order_by="SpaceUnit.id",
    )
    bookings: Mapped[list["Booking"]] = relationship(back_populates="space")
    event_requests: Mapped[list["EventRequest"]] = relationship(back_populates="space")
    table_sessions: Mapped[list["TableSession"]] = relationship(back_populates="space")
    orders: Mapped[list["Order"]] = relationship(back_populates="space")


class SpaceMedia(TimestampMixin, Base):
    """Photo or video assets attached to a space."""

    __tablename__ = "space_media"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    space_id: Mapped[int] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    type: Mapped[MediaType] = mapped_column(
        pg_enum(MediaType, "media_type_enum"),
        nullable=False,
    )
    url: Mapped[str] = mapped_column(String(512), nullable=False)
    poster_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    sort_order: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    space: Mapped["Space"] = relationship(back_populates="media")


class SpaceBlock(TimestampMixin, Base):
    """Technical maintenance or manual block intervals preventing bookings."""

    __tablename__ = "space_blocks"
    __table_args__ = (
        ExcludeConstraint(
            ("space_id", "="),
            ("during", "&&"),
            name="excl_space_blocks_overlap",
            using="gist",
        ).ddl_if(dialect="postgresql"),
        Index("ix_space_blocks_space_id", "space_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    space_id: Mapped[int] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
    )
    during: Mapped[TimeRange] = mapped_column(TstzRangeType, nullable=False)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_staff_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    space: Mapped["Space"] = relationship(back_populates="blocks")
    created_by_staff: Mapped["User | None"] = relationship()


class FloorPlan(TimestampMixin, Base):
    """Per-floor interactive SVG map metadata (1st floor / 2nd floor)."""

    __tablename__ = "floor_plans"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    floor: Mapped[int] = mapped_column(SmallInteger, unique=True, nullable=False)
    title_uz: Mapped[str] = mapped_column(String(160), nullable=False)
    title_ru: Mapped[str | None] = mapped_column(String(160), nullable=True)
    title_en: Mapped[str | None] = mapped_column(String(160), nullable=True)
    background_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    svg_viewbox: Mapped[str] = mapped_column(String(64), nullable=False, default="0 0 1200 800")


class SpaceUnit(TimestampMixin, Base):
    """Individual mixed-size table or unit inside a pool space (e.g., 4/6/8 seats)."""

    __tablename__ = "space_units"
    __table_args__ = (
        UniqueConstraint("space_id", "label", name="uq_space_units_space_label"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    space_id: Mapped[int] = mapped_column(
        ForeignKey("spaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    label: Mapped[str] = mapped_column(String(64), nullable=False)
    seats: Mapped[int] = mapped_column(Integer, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    space: Mapped["Space"] = relationship(back_populates="units")
