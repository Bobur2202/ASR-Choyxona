from datetime import datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import (
    MenuUnit,
    OrderStatus,
    OrderType,
    WaiterCallStatus,
    WaiterCallType,
)


class MenuItemStockPatch(BaseModel):
    """Toggle menu item stop-list availability."""

    in_stock: bool


class MenuItemAdminPatch(BaseModel):
    """Admin partial update for menu item pricing, stock, and review flag."""

    name_uz: str | None = Field(default=None, min_length=1, max_length=200)
    name_ru: str | None = Field(default=None, max_length=200)
    name_en: str | None = Field(default=None, max_length=200)
    price_tiyin: int | None = Field(default=None, ge=0)
    price_on_request: bool | None = None
    in_stock: bool | None = None
    requires_preorder: bool | None = None
    is_popular: bool | None = None
    needs_review: bool | None = None
    needs_review_note: str | None = None
    image_url: str | None = Field(default=None, max_length=512)


class MenuVariantAdminPatch(BaseModel):
    """Admin partial update for dish variant label or price."""

    label: str | None = Field(default=None, min_length=1, max_length=64)
    price_tiyin: int | None = Field(default=None, ge=0)


class AdminMenuItemRead(BaseModel):
    """Full menu item view for staff/admin including stop-list and needs_review."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    category_id: int
    code: str
    name_uz: str
    name_ru: str | None
    name_en: str | None
    unit: MenuUnit
    unit_label: str | None
    price_tiyin: int | None
    price_on_request: bool
    requires_preorder: bool
    in_stock: bool
    is_popular: bool
    needs_review: bool
    needs_review_note: str | None
    image_url: str | None = None


class OrderItemCreate(BaseModel):
    """Single item line requested in an order."""

    item_id: int
    variant_id: int | None = None
    quantity: Decimal = Field(gt=Decimal("0"))
    notes: str | None = Field(default=None, max_length=500)


class OrderCreateRequest(BaseModel):
    """Create preorder or takeaway order (dine_in goes via QR session or staff)."""

    type: OrderType
    booking_id: int | None = None
    space_id: int | None = None
    notes: str | None = Field(default=None, max_length=1000)
    items: list[OrderItemCreate] = Field(min_length=1)


class QrOrderCreateRequest(BaseModel):
    """Add dishes to a dine_in order inside an active QR table session."""

    notes: str | None = Field(default=None, max_length=1000)
    items: list[OrderItemCreate] = Field(min_length=1)


class OrderItemRead(BaseModel):
    """Frozen line item inside an order."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    item_id: int
    variant_id: int | None
    quantity: Decimal
    price_at_time_tiyin: int
    notes: str | None


class OrderRead(BaseModel):
    """Serialized order with frozen line items."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    type: OrderType
    booking_id: int | None
    space_id: int | None
    session_id: int | None
    user_id: int | None
    status: OrderStatus
    total_tiyin: int
    payment_method: str | None
    paid: bool
    notes: str | None
    items: list[OrderItemRead]
    created_at: datetime


class OrderStatusPatchRequest(BaseModel):
    """Kitchen/waiter/admin order status transition."""

    status: OrderStatus


class OrderPaymentPatchRequest(BaseModel):
    """In-venue payment marking by staff (no online payment)."""

    payment_method: Literal["cash", "card_terminal", "click_pass", "card_transfer"]
    paid: bool = True


class KitchenPreorderRead(BaseModel):
    """Pre-order scheduled for kitchen preparation aligned to booking arrival time."""

    order_id: int
    booking_id: int
    space_id: int
    status: OrderStatus
    guests_count: int
    arrival_at_utc: datetime
    arrival_at_tashkent: str
    kitchen_start_at_utc: datetime | None
    kitchen_start_at_tashkent: str | None
    preorder_lead_minutes: int | None
    total_tiyin: int
    items: list[OrderItemRead]


class QrTokenRead(BaseModel):
    """Signed static QR token and scan URL for a space."""

    space_id: int
    space_code: str
    qr_version: int
    qr_token: str


class QrScanRequest(BaseModel):
    """QR code scan payload."""

    qr_token: str = Field(min_length=5, max_length=256)


class TableSessionRead(BaseModel):
    """Active dine-in table session opened from QR scan."""

    id: int
    space_id: int
    space_code: str
    booking_id: int | None
    session_token: str
    physical_call_button: bool | None
    opened_at: datetime
    expires_at: datetime | None
    closed_at: datetime | None


class WaiterCallCreateRequest(BaseModel):
    """Guest call for waiter or bill inside a QR session."""

    type: WaiterCallType


class WaiterCallStatusPatchRequest(BaseModel):
    """Staff update for waiter call status."""

    status: WaiterCallStatus


class WaiterCallRead(BaseModel):
    """Serialized waiter/bill call."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    session_id: int
    type: WaiterCallType
    status: WaiterCallStatus
    created_at: datetime


class SessionBillRead(BaseModel):
    """Informational running total across orders in a QR table session."""

    session_id: int
    space_id: int
    total_tiyin: int
    paid_tiyin: int
    unpaid_tiyin: int
    display_only: bool = True
    orders: list[OrderRead]


class StaffOrderCreateRequest(BaseModel):
    """Manual dine-in/takeaway order created by waiter or manager."""

    space_id: int
    session_id: int | None = None
    booking_id: int | None = None
    notes: str | None = Field(default=None, max_length=1000)
    items: list[OrderItemCreate] = Field(min_length=1)


class StaffOrderItemRead(BaseModel):
    """Order line item enriched with dish & variant display names."""

    id: int
    item_id: int
    item_name_uz: str
    item_unit: MenuUnit
    variant_id: int | None
    variant_label: str | None
    quantity: Decimal
    price_at_time_tiyin: int
    notes: str | None


class StaffOrderRead(BaseModel):
    """Enriched order view for Kitchen KDS, Kanban, and Waiter PWA."""

    id: int
    type: OrderType
    booking_id: int | None
    booking_start_at: datetime | None
    booking_guest_name: str | None
    space_id: int | None
    space_code: str | None
    space_name_uz: str | None
    session_id: int | None
    user_id: int | None
    status: OrderStatus
    total_tiyin: int
    payment_method: str | None
    paid: bool
    notes: str | None
    items: list[StaffOrderItemRead]
    created_at: datetime


class StaffTableSessionSummary(BaseModel):
    """Active dine-in QR or waiter table session with bill & waiter-call summary."""

    id: int
    space_id: int
    space_code: str
    space_name_uz: str
    booking_id: int | None
    opened_at: datetime
    expires_at: datetime | None
    total_tiyin: int
    paid_tiyin: int
    unpaid_tiyin: int
    orders_count: int
    open_calls_count: int


class WaiterCallDetailRead(BaseModel):
    """Waiter or bill call enriched with table/space details."""

    id: int
    session_id: int
    space_id: int
    space_code: str
    space_name_uz: str
    type: WaiterCallType
    status: WaiterCallStatus
    created_at: datetime
