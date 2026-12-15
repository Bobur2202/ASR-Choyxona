from datetime import date as date_type
from typing import TYPE_CHECKING

from sqlalchemy import BigInteger, Boolean, Date, ForeignKey, Index, Integer, String, Text, text
from sqlalchemy.dialects.postgresql import ExcludeConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TimestampMixin
from app.models.enums import BookingPurpose, BookingSource, BookingStatus, EventRequestStatus
from app.models.types import TimeRange, TstzRangeType, pg_enum

if TYPE_CHECKING:
    from app.models.order import Order
    from app.models.space import Space
    from app.models.user import User


class Booking(TimestampMixin, Base):
    """Table/room reservation supporting exclusive, pool, and walk-in modes."""

    __tablename__ = "bookings"
    __table_args__ = (
        ExcludeConstraint(
            ("space_id", "="),
            ("during", "&&"),
            name="excl_bookings_exclusive_overlap",
            where=text("is_exclusive AND status IN ('pending', 'confirmed', 'seated')"),
            using="gist",
        ).ddl_if(dialect="postgresql"),
        Index("ix_bookings_space_status", "space_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    space_id: Mapped[int] = mapped_column(
        ForeignKey("spaces.id", ondelete="RESTRICT"),
        nullable=False,
    )
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    guest_name: Mapped[str] = mapped_column(String(160), nullable=False)
    guest_phone: Mapped[str] = mapped_column(String(32), nullable=False)
    during: Mapped[TimeRange] = mapped_column(TstzRangeType, nullable=False)
    guests_count: Mapped[int] = mapped_column(Integer, nullable=False)
    units_needed: Mapped[int | None] = mapped_column(Integer, nullable=True)

    status: Mapped[BookingStatus] = mapped_column(
        pg_enum(BookingStatus, "booking_status_enum"),
        nullable=False,
        default=BookingStatus.PENDING,
    )
    source: Mapped[BookingSource] = mapped_column(
        pg_enum(BookingSource, "booking_source_enum"),
        nullable=False,
        default=BookingSource.WEB,
    )
    purpose: Mapped[BookingPurpose] = mapped_column(
        pg_enum(BookingPurpose, "booking_purpose_enum"),
        nullable=False,
        default=BookingPurpose.REGULAR,
    )
    is_exclusive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by_staff_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )

    space: Mapped["Space"] = relationship(back_populates="bookings")
    user: Mapped["User | None"] = relationship(
        foreign_keys=[user_id],
        back_populates="bookings",
    )
    created_by_staff: Mapped["User | None"] = relationship(
        foreign_keys=[created_by_staff_id],
    )
    orders: Mapped[list["Order"]] = relationship(back_populates="booking")


class EventRequest(TimestampMixin, Base):
    """Banquet and custom event inquiry (not a direct calendar booking)."""

    __tablename__ = "event_requests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    space_id: Mapped[int | None] = mapped_column(
        ForeignKey("spaces.id", ondelete="SET NULL"),
        nullable=True,
    )
    event_type: Mapped[str] = mapped_column(String(120), nullable=False)
    event_date: Mapped[date_type] = mapped_column(Date, nullable=False)
    guests_count: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    phone: Mapped[str] = mapped_column(String(32), nullable=False)
    comment: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[EventRequestStatus] = mapped_column(
        pg_enum(EventRequestStatus, "event_request_status_enum"),
        nullable=False,
        default=EventRequestStatus.NEW,
    )
    quote_tiyin: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    space: Mapped["Space | None"] = relationship(back_populates="event_requests")
