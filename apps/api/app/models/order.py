from datetime import UTC, datetime
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, TimestampMixin
from app.models.enums import OrderStatus, OrderType, WaiterCallStatus, WaiterCallType
from app.models.types import pg_enum

if TYPE_CHECKING:
    from app.models.booking import Booking
    from app.models.menu import MenuItem, MenuItemVariant
    from app.models.space import Space
    from app.models.user import User


class TableSession(TimestampMixin, Base):
    """Active QR dine-in session opened at a space."""

    __tablename__ = "table_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    space_id: Mapped[int] = mapped_column(
        ForeignKey("spaces.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    booking_id: Mapped[int | None] = mapped_column(
        ForeignKey("bookings.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    qr_token: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    opened_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        nullable=False,
    )
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    space: Mapped["Space"] = relationship(back_populates="table_sessions")
    orders: Mapped[list["Order"]] = relationship(back_populates="table_session")
    waiter_calls: Mapped[list["WaiterCall"]] = relationship(
        back_populates="session",
        cascade="all, delete-orphan",
    )


class Order(TimestampMixin, Base):
    """Pre-order, dine-in QR order, or takeaway order (money stored in tiyin)."""

    __tablename__ = "orders"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    type: Mapped[OrderType] = mapped_column(
        pg_enum(OrderType, "order_type_enum"),
        nullable=False,
    )
    booking_id: Mapped[int | None] = mapped_column(
        ForeignKey("bookings.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    space_id: Mapped[int | None] = mapped_column(
        ForeignKey("spaces.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    session_id: Mapped[int | None] = mapped_column(
        ForeignKey("table_sessions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    status: Mapped[OrderStatus] = mapped_column(
        pg_enum(OrderStatus, "order_status_enum"),
        nullable=False,
        default=OrderStatus.NEW,
    )
    total_tiyin: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    payment_method: Mapped[str | None] = mapped_column(String(32), nullable=True)
    paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    booking: Mapped["Booking | None"] = relationship(back_populates="orders")
    space: Mapped["Space | None"] = relationship(back_populates="orders")
    table_session: Mapped["TableSession | None"] = relationship(back_populates="orders")
    user: Mapped["User | None"] = relationship(back_populates="orders")
    items: Mapped[list["OrderItem"]] = relationship(
        back_populates="order",
        cascade="all, delete-orphan",
    )


class OrderItem(TimestampMixin, Base):
    """Line item inside an order with frozen unit price in tiyin."""

    __tablename__ = "order_items"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    order_id: Mapped[int] = mapped_column(
        ForeignKey("orders.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    item_id: Mapped[int] = mapped_column(
        ForeignKey("menu_items.id", ondelete="RESTRICT"),
        nullable=False,
    )
    variant_id: Mapped[int | None] = mapped_column(
        ForeignKey("menu_item_variants.id", ondelete="SET NULL"),
        nullable=True,
    )
    quantity: Mapped[Decimal] = mapped_column(Numeric(6, 2), nullable=False)
    price_at_time_tiyin: Mapped[int] = mapped_column(BigInteger, nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    order: Mapped["Order"] = relationship(back_populates="items")
    item: Mapped["MenuItem"] = relationship(back_populates="order_items")
    variant: Mapped["MenuItemVariant | None"] = relationship()


class WaiterCall(TimestampMixin, Base):
    """Guest call for waiter or bill from QR table session."""

    __tablename__ = "waiter_calls"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    session_id: Mapped[int] = mapped_column(
        ForeignKey("table_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    type: Mapped[WaiterCallType] = mapped_column(
        pg_enum(WaiterCallType, "waiter_call_type_enum"),
        nullable=False,
    )
    status: Mapped[WaiterCallStatus] = mapped_column(
        pg_enum(WaiterCallStatus, "waiter_call_status_enum"),
        nullable=False,
        default=WaiterCallStatus.PENDING,
    )

    session: Mapped["TableSession"] = relationship(back_populates="waiter_calls")
