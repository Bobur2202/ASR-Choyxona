import secrets
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import Settings
from app.core.exceptions import (
    BadRequestException,
    ConflictException,
    ForbiddenException,
    NotFoundException,
    TooManyRequestsException,
    UnauthorizedException,
)
from app.core.security import create_space_qr_token, verify_space_qr_token
from app.core.sse import SseEventBus
from app.models.booking import Booking
from app.models.enums import (
    BookingStatus,
    MenuUnit,
    OrderStatus,
    OrderType,
    UserRole,
    WaiterCallStatus,
    WaiterCallType,
)
from app.models.menu import Category, MenuItem, MenuItemVariant
from app.models.order import Order, OrderItem, TableSession, WaiterCall
from app.models.space import Space
from app.models.user import User
from app.models.venue import VenueSettings
from app.schemas.order import (
    KitchenPreorderRead,
    MenuItemAdminPatch,
    OrderItemCreate,
    OrderItemRead,
    OrderRead,
    QrTokenRead,
    SessionBillRead,
    StaffOrderCreateRequest,
    StaffOrderItemRead,
    StaffOrderRead,
    StaffTableSessionSummary,
    TableSessionRead,
    WaiterCallDetailRead,
)
from app.services.audit_service import AuditService
from app.services.booking_service import BookingService

ALLOWED_ORDER_TRANSITIONS: dict[OrderStatus, tuple[OrderStatus, ...]] = {
    OrderStatus.NEW: (OrderStatus.ACCEPTED, OrderStatus.COOKING, OrderStatus.CANCELLED),
    OrderStatus.ACCEPTED: (OrderStatus.COOKING, OrderStatus.READY, OrderStatus.CANCELLED),
    OrderStatus.COOKING: (OrderStatus.READY, OrderStatus.CANCELLED),
    OrderStatus.READY: (OrderStatus.SERVED, OrderStatus.COMPLETED, OrderStatus.CANCELLED),
    OrderStatus.SERVED: (OrderStatus.COMPLETED,),
    OrderStatus.COMPLETED: (),
    OrderStatus.CANCELLED: (),
}


def _validate_quantity_for_unit(unit: MenuUnit, quantity: Decimal) -> None:
    if quantity <= Decimal("0"):
        raise BadRequestException(
            code="INVALID_QUANTITY",
            message="Miqdor musbat bo'lishi kerak.",
        )
    if unit == MenuUnit.KG:
        # Must be an exact 0.5 kg step (e.g. 0.5, 1.0, 1.5, 2.0)
        if (quantity * Decimal("2")) % Decimal("1") != Decimal("0"):
            raise BadRequestException(
                code="INVALID_QUANTITY_STEP",
                message="Kilogramm li taomlar faqat 0.5 kg qadam bilan buyurtma qilinadi.",
            )
    else:
        if quantity % Decimal("1") != Decimal("0"):
            raise BadRequestException(
                code="INVALID_QUANTITY_STEP",
                message="Bu taom miqdori butun son bo'lishi kerak.",
            )


class OrderService:
    """Domain service for menu stock, orders, kitchen preorders, QR sessions, and waiter calls."""

    def __init__(
        self,
        *,
        session: AsyncSession,
        settings: Settings,
        redis: Any = None,
        sse_bus: SseEventBus | None = None,
    ) -> None:
        self.session = session
        self.settings = settings
        self.redis = redis
        self.sse_bus = sse_bus
        self.audit = AuditService(session)

    async def _publish(
        self,
        *,
        channels: list[str],
        event: str,
        data: dict[str, Any],
    ) -> None:
        if self.sse_bus is not None:
            await self.sse_bus.publish(channels=channels, event=event, data=data)

    async def _load_order(self, order_id: int) -> Order | None:
        stmt = select(Order).options(selectinload(Order.items)).where(Order.id == order_id)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def list_all_categories_for_admin(self) -> list[Category]:
        stmt = (
            select(Category)
            .options(selectinload(Category.items).selectinload(MenuItem.variants))
            .order_by(Category.sort_order.asc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def set_menu_item_stock(
        self,
        *,
        item_id: int,
        in_stock: bool,
        staff: User,
        ip_address: str | None = None,
    ) -> MenuItem:
        item = (
            await self.session.execute(select(MenuItem).where(MenuItem.id == item_id))
        ).scalar_one_or_none()
        if item is None:
            raise NotFoundException(code="MENU_ITEM_NOT_FOUND", message="Taom topilmadi.")

        old_stock = item.in_stock
        item.in_stock = in_stock
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=staff.id,
            action="menu_item.stock_updated",
            entity_type="menu_item",
            entity_id=item.id,
            old_values={"in_stock": old_stock},
            new_values={"in_stock": in_stock},
            ip_address=ip_address,
        )
        await self._publish(
            channels=["menu", "kitchen", "waiters", "admin"],
            event="menu.stock_updated",
            data={"item_id": item.id, "code": item.code, "in_stock": in_stock},
        )
        return item

    async def admin_patch_menu_item(
        self,
        *,
        item_id: int,
        patch: MenuItemAdminPatch,
        admin: User,
        ip_address: str | None = None,
    ) -> MenuItem:
        item = (
            await self.session.execute(select(MenuItem).where(MenuItem.id == item_id))
        ).scalar_one_or_none()
        if item is None:
            raise NotFoundException(code="MENU_ITEM_NOT_FOUND", message="Taom topilmadi.")

        updates = patch.model_dump(exclude_unset=True)
        old_values = {k: getattr(item, k) for k in updates}
        for key, value in updates.items():
            setattr(item, key, value)
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=admin.id,
            action="menu_item.updated",
            entity_type="menu_item",
            entity_id=item.id,
            old_values=old_values,
            new_values=updates,
            ip_address=ip_address,
        )
        if "in_stock" in updates:
            await self._publish(
                channels=["menu", "kitchen", "waiters", "admin"],
                event="menu.stock_updated",
                data={"item_id": item.id, "code": item.code, "in_stock": item.in_stock},
            )
        else:
            await self._publish(
                channels=["menu", "kitchen", "waiters", "admin"],
                event="menu.updated",
                data={"item_id": item.id, "code": item.code},
            )
        return item

    async def create_order(
        self,
        *,
        order_type: OrderType,
        items_input: list[OrderItemCreate],
        booking_id: int | None = None,
        space_id: int | None = None,
        session_id: int | None = None,
        user: User | None = None,
        notes: str | None = None,
    ) -> Order:
        resolved_space_id = space_id

        if order_type == OrderType.PREORDER:
            if booking_id is None:
                raise BadRequestException(
                    code="BOOKING_REQUIRED_FOR_PREORDER",
                    message="Oldindan buyurtma (preorder) bronga bog'lanishi shart.",
                )
            booking = (
                await self.session.execute(select(Booking).where(Booking.id == booking_id))
            ).scalar_one_or_none()
            if booking is None:
                raise NotFoundException(code="BOOKING_NOT_FOUND", message="Bron topilmadi.")
            if user is not None and user.role == UserRole.CLIENT and booking.user_id != user.id:
                raise ForbiddenException(
                    code="NOT_BOOKING_OWNER",
                    message="Faqat o'zingizning broningizga pre-order qo'sha olasiz.",
                )
            if booking.status in (
                BookingStatus.CANCELLED,
                BookingStatus.NO_SHOW,
                BookingStatus.COMPLETED,
            ):
                raise ConflictException(
                    code="INVALID_BOOKING_STATUS",
                    message="Bekor qilingan yoki yakunlangan bronga pre-order qo'shib bo'lmaydi.",
                )
            venue = (
                await self.session.execute(select(VenueSettings).where(VenueSettings.id == 1))
            ).scalar_one_or_none()
            if venue is not None:
                BookingService(self.session).validate_preorder_lead_time(
                    booking=booking,
                    venue=venue,
                )
            resolved_space_id = booking.space_id

        elif order_type == OrderType.DINE_IN and session_id is None and space_id is None:
            raise BadRequestException(
                code="SESSION_OR_SPACE_REQUIRED",
                message="Stolda buyurtma uchun QR sessiya yoki joy ID ko'rsatilishi shart.",
            )

        line_models: list[OrderItem] = []
        total_tiyin = 0

        for line in items_input:
            item = (
                await self.session.execute(
                    select(MenuItem)
                    .options(selectinload(MenuItem.variants))
                    .where(MenuItem.id == line.item_id)
                )
            ).scalar_one_or_none()
            if item is None:
                raise NotFoundException(
                    code="MENU_ITEM_NOT_FOUND",
                    message=f"Taom #{line.item_id} topilmadi.",
                )
            if not item.in_stock:
                raise BadRequestException(
                    code="ITEM_OUT_OF_STOCK",
                    message=f"'{item.name_uz}' hozirda stop-listda (mavjud emas).",
                )
            if item.requires_preorder and order_type != OrderType.PREORDER:
                raise BadRequestException(
                    code="PREORDER_REQUIRED",
                    message=f"'{item.name_uz}' faqat oldindan buyurtma (preorder) orqali olinadi.",
                )

            _validate_quantity_for_unit(item.unit, line.quantity)

            unit_price: int
            if line.variant_id is not None:
                variant: MenuItemVariant | None = next(
                    (v for v in item.variants if v.id == line.variant_id),
                    None,
                )
                if variant is None:
                    raise BadRequestException(
                        code="INVALID_VARIANT",
                        message="Tanlangan variant ushbu taomga tegishli emas.",
                    )
                unit_price = variant.price_tiyin
            else:
                if item.variants:
                    raise BadRequestException(
                        code="VARIANT_REQUIRED",
                        message=f"'{item.name_uz}' uchun variant tanlang.",
                    )
                if item.price_on_request or item.price_tiyin is None:
                    raise BadRequestException(
                        code="PRICE_ON_REQUEST_REQUIRES_STAFF",
                        message=f"'{item.name_uz}' narxi so'rov bo'yicha belgilanadi.",
                    )
                unit_price = item.price_tiyin

            line_total = int(Decimal(unit_price) * line.quantity)
            total_tiyin += line_total
            line_models.append(
                OrderItem(
                    item_id=item.id,
                    variant_id=line.variant_id,
                    quantity=line.quantity,
                    price_at_time_tiyin=unit_price,
                    notes=line.notes,
                )
            )

        order = Order(
            type=order_type,
            booking_id=booking_id,
            space_id=resolved_space_id,
            session_id=session_id,
            user_id=user.id if user is not None else None,
            status=OrderStatus.NEW,
            total_tiyin=total_tiyin,
            paid=False,
            notes=notes,
            items=line_models,
        )
        self.session.add(order)
        await self.session.flush()

        loaded = await self._load_order(order.id)
        assert loaded is not None

        await self._publish(
            channels=["kitchen", "waiters", "admin"],
            event="order.created",
            data={
                "order_id": loaded.id,
                "type": loaded.type.value,
                "space_id": loaded.space_id,
                "session_id": loaded.session_id,
                "total_tiyin": loaded.total_tiyin,
                "status": loaded.status.value,
            },
        )
        return loaded

    async def list_user_orders(self, user_id: int) -> list[Order]:
        stmt = (
            select(Order)
            .options(selectinload(Order.items))
            .where(Order.user_id == user_id)
            .order_by(Order.created_at.desc(), Order.id.desc())
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def update_order_status(
        self,
        *,
        order_id: int,
        new_status: OrderStatus,
        staff: User,
        ip_address: str | None = None,
    ) -> Order:
        order = await self._load_order(order_id)
        if order is None:
            raise NotFoundException(code="ORDER_NOT_FOUND", message="Buyurtma topilmadi.")
        allowed = ALLOWED_ORDER_TRANSITIONS.get(order.status, ())
        if new_status not in allowed:
            raise ConflictException(
                code="INVALID_ORDER_STATUS",
                message=(
                    f"Buyurtmani '{order.status.value}' holatidan "
                    f"'{new_status.value}' holatiga o'tkazib bo'lmaydi."
                ),
            )
        old_status = order.status
        order.status = new_status
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=staff.id,
            action="order.status_updated",
            entity_type="order",
            entity_id=order.id,
            old_values={"status": old_status.value},
            new_values={"status": new_status.value},
            ip_address=ip_address,
        )
        await self._publish(
            channels=["kitchen", "waiters", "admin"],
            event="order.status_updated",
            data={
                "order_id": order.id,
                "space_id": order.space_id,
                "status": order.status.value,
            },
        )
        return order

    async def mark_order_payment(
        self,
        *,
        order_id: int,
        payment_method: str,
        paid: bool,
        staff: User,
        ip_address: str | None = None,
    ) -> Order:
        order = await self._load_order(order_id)
        if order is None:
            raise NotFoundException(code="ORDER_NOT_FOUND", message="Buyurtma topilmadi.")
        old_values = {"payment_method": order.payment_method, "paid": order.paid}
        order.payment_method = payment_method
        order.paid = paid
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=staff.id,
            action="order.payment_updated",
            entity_type="order",
            entity_id=order.id,
            old_values=old_values,
            new_values={"payment_method": payment_method, "paid": paid},
            ip_address=ip_address,
        )
        await self._publish(
            channels=["waiters", "admin"],
            event="order.payment_updated",
            data={
                "order_id": order.id,
                "payment_method": payment_method,
                "paid": paid,
            },
        )
        return order

    async def list_kitchen_preorders(self) -> list[KitchenPreorderRead]:
        venue = (
            await self.session.execute(select(VenueSettings).where(VenueSettings.id == 1))
        ).scalar_one_or_none()
        tz = ZoneInfo(venue.timezone if venue else "Asia/Tashkent")
        lead_minutes = venue.preorder_lead_minutes if venue else None

        stmt = (
            select(Order)
            .options(selectinload(Order.items), selectinload(Order.booking))
            .where(
                Order.type == OrderType.PREORDER,
                Order.status.notin_((OrderStatus.CANCELLED, OrderStatus.COMPLETED)),
                Order.booking_id.is_not(None),
            )
        )
        orders = list((await self.session.execute(stmt)).scalars().all())
        active_orders = [
            o
            for o in orders
            if o.booking is not None
            and o.booking.status not in (BookingStatus.CANCELLED, BookingStatus.NO_SHOW)
        ]
        active_orders.sort(key=lambda o: o.booking.during.start_utc)  # type: ignore[union-attr]

        result: list[KitchenPreorderRead] = []
        for order in active_orders:
            assert order.booking is not None
            arrival_utc = order.booking.during.start_utc
            arrival_local = arrival_utc.astimezone(tz)
            kitchen_start_utc = (
                arrival_utc - timedelta(minutes=lead_minutes) if lead_minutes is not None else None
            )
            kitchen_start_local = (
                kitchen_start_utc.astimezone(tz).isoformat()
                if kitchen_start_utc is not None
                else None
            )
            result.append(
                KitchenPreorderRead(
                    order_id=order.id,
                    booking_id=order.booking.id,
                    space_id=order.booking.space_id,
                    status=order.status,
                    guests_count=order.booking.guests_count,
                    arrival_at_utc=arrival_utc,
                    arrival_at_tashkent=arrival_local.isoformat(),
                    kitchen_start_at_utc=kitchen_start_utc,
                    kitchen_start_at_tashkent=kitchen_start_local,
                    preorder_lead_minutes=lead_minutes,
                    total_tiyin=order.total_tiyin,
                    items=[OrderItemRead.model_validate(i) for i in order.items],
                )
            )
        return result

    async def get_space_qr_token(self, *, space_id: int) -> QrTokenRead:
        space = (
            await self.session.execute(select(Space).where(Space.id == space_id))
        ).scalar_one_or_none()
        if space is None:
            raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi.")
        token = create_space_qr_token(
            space_id=space.id,
            qr_version=space.qr_version,
            settings=self.settings,
        )
        return QrTokenRead(
            space_id=space.id,
            space_code=space.code,
            qr_version=space.qr_version,
            qr_token=token,
        )

    async def rotate_space_qr_token(
        self,
        *,
        space_id: int,
        actor: User,
        ip_address: str | None = None,
    ) -> QrTokenRead:
        space = (
            await self.session.execute(select(Space).where(Space.id == space_id))
        ).scalar_one_or_none()
        if space is None:
            raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi.")
        old_version = space.qr_version
        space.qr_version += 1
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=actor.id,
            action="space.qr_rotated",
            entity_type="space",
            entity_id=space.id,
            old_values={"qr_version": old_version},
            new_values={"qr_version": space.qr_version},
            ip_address=ip_address,
        )
        token = create_space_qr_token(
            space_id=space.id,
            qr_version=space.qr_version,
            settings=self.settings,
        )
        return QrTokenRead(
            space_id=space.id,
            space_code=space.code,
            qr_version=space.qr_version,
            qr_token=token,
        )

    async def _check_rate_limit(self, key: str, limit: int, window_seconds: int) -> None:
        if self.redis is None:
            return
        count = int(await self.redis.incr(key))
        if count == 1:
            await self.redis.expire(key, window_seconds)
        if count > limit:
            raise TooManyRequestsException(
                code="RATE_LIMIT_EXCEEDED",
                message="Juda ko'p urinish. Biroz kutib qayta urinib ko'ring.",
            )

    async def scan_qr_and_open_session(
        self,
        *,
        qr_token: str,
        client_ip: str,
    ) -> TableSessionRead:
        await self._check_rate_limit(
            f"qr:scan:rl:{client_ip}",
            self.settings.qr_scan_rate_limit_max,
            60,
        )
        space_id, qr_version = verify_space_qr_token(qr_token, settings=self.settings)

        space = (
            await self.session.execute(select(Space).where(Space.id == space_id))
        ).scalar_one_or_none()
        if space is None or not space.is_active:
            raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi yoki faol emas.")
        if space.qr_version != qr_version:
            raise UnauthorizedException(
                code="QR_TOKEN_ROTATED",
                message="Ushbu QR kod yangilangan va eskirgan. Yangi QR kodni skanerlang.",
            )

        now_utc = datetime.now(UTC)
        open_sessions = (
            (
                await self.session.execute(
                    select(TableSession).where(
                        TableSession.space_id == space.id,
                        TableSession.closed_at.is_(None),
                    )
                )
            )
            .scalars()
            .all()
        )

        active_session: TableSession | None = None
        for existing in open_sessions:
            exp = existing.expires_at
            if exp is not None and exp.tzinfo is None:
                exp = exp.replace(tzinfo=UTC)
            if exp is None or exp > now_utc:
                active_session = existing
                break

        if active_session is None:
            # Link to currently active booking if one exists for this space
            bookings = (
                (
                    await self.session.execute(
                        select(Booking).where(
                            Booking.space_id == space.id,
                            Booking.status.in_((BookingStatus.SEATED, BookingStatus.CONFIRMED)),
                        )
                    )
                )
                .scalars()
                .all()
            )
            matching_booking = next(
                (b for b in bookings if b.during.start_utc <= now_utc <= b.during.end_utc),
                None,
            )
            active_session = TableSession(
                space_id=space.id,
                booking_id=matching_booking.id if matching_booking else None,
                qr_token=secrets.token_urlsafe(24),
                opened_at=now_utc,
                expires_at=now_utc + timedelta(hours=self.settings.qr_session_ttl_hours),
            )
            self.session.add(active_session)
            await self.session.flush()

        return TableSessionRead(
            id=active_session.id,
            space_id=space.id,
            space_code=space.code,
            booking_id=active_session.booking_id,
            session_token=active_session.qr_token,
            physical_call_button=space.call_button,
            opened_at=active_session.opened_at,
            expires_at=active_session.expires_at,
            closed_at=active_session.closed_at,
        )

    async def verify_table_session(
        self,
        *,
        session_id: int,
        session_token: str | None,
        now_utc: datetime | None = None,
    ) -> TableSession:
        if not session_token:
            raise UnauthorizedException(
                code="SESSION_TOKEN_REQUIRED",
                message="Stol sessiya tokeni (X-Session-Token) talab qilinadi.",
            )
        tbl_session = (
            await self.session.execute(select(TableSession).where(TableSession.id == session_id))
        ).scalar_one_or_none()
        if tbl_session is None or tbl_session.qr_token != session_token:
            raise UnauthorizedException(
                code="INVALID_SESSION_TOKEN",
                message="Stol sessiyasi topilmadi yoki token noto'g'ri.",
            )
        if tbl_session.closed_at is not None:
            raise UnauthorizedException(
                code="SESSION_CLOSED",
                message="Stol sessiyasi yopilgan. Qaytadan QR skanerlang.",
            )
        current = now_utc or datetime.now(UTC)
        exp = tbl_session.expires_at
        if exp is not None:
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=UTC)
            if current >= exp:
                raise UnauthorizedException(
                    code="SESSION_EXPIRED",
                    message="Stol sessiyasi muddati tugagan. Qaytadan QR skanerlang.",
                )
        return tbl_session

    async def create_waiter_call(
        self,
        *,
        session: TableSession,
        call_type: WaiterCallType,
    ) -> WaiterCall:
        await self._check_rate_limit(
            f"qr:call:rl:{session.id}:{call_type.value}",
            1,
            self.settings.waiter_call_cooldown_seconds,
        )
        call = WaiterCall(
            session_id=session.id,
            type=call_type,
            status=WaiterCallStatus.PENDING,
        )
        self.session.add(call)
        await self.session.flush()

        await self._publish(
            channels=["waiters", "admin"],
            event="waiter.called",
            data={
                "call_id": call.id,
                "session_id": session.id,
                "space_id": session.space_id,
                "type": call_type.value,
            },
        )
        return call

    async def get_session_bill(self, *, session: TableSession) -> SessionBillRead:
        stmt = (
            select(Order)
            .options(selectinload(Order.items))
            .where(
                Order.session_id == session.id,
                Order.status != OrderStatus.CANCELLED,
            )
            .order_by(Order.created_at.asc(), Order.id.asc())
        )
        orders = list((await self.session.execute(stmt)).scalars().all())
        total_tiyin = sum(o.total_tiyin for o in orders)
        paid_tiyin = sum(o.total_tiyin for o in orders if o.paid)
        return SessionBillRead(
            session_id=session.id,
            space_id=session.space_id,
            total_tiyin=total_tiyin,
            paid_tiyin=paid_tiyin,
            unpaid_tiyin=total_tiyin - paid_tiyin,
            display_only=True,
            orders=[OrderRead.model_validate(o) for o in orders],
        )

    async def close_session(
        self,
        *,
        session_id: int,
        staff: User,
        ip_address: str | None = None,
    ) -> TableSession:
        tbl_session = (
            await self.session.execute(select(TableSession).where(TableSession.id == session_id))
        ).scalar_one_or_none()
        if tbl_session is None:
            raise NotFoundException(code="SESSION_NOT_FOUND", message="Stol sessiyasi topilmadi.")
        tbl_session.closed_at = datetime.now(UTC)
        await self.session.flush()
        await self.audit.log_action(
            actor_user_id=staff.id,
            action="table_session.closed",
            entity_type="table_session",
            entity_id=tbl_session.id,
            old_values={"closed_at": None},
            new_values={"closed_at": tbl_session.closed_at.isoformat()},
            ip_address=ip_address,
        )
        await self._publish(
            channels=["waiters", "admin"],
            event="session.closed",
            data={"session_id": tbl_session.id, "space_id": tbl_session.space_id},
        )
        return tbl_session

    async def update_waiter_call_status(
        self,
        *,
        call_id: int,
        new_status: WaiterCallStatus,
        staff: User,
    ) -> WaiterCall:
        call = (
            await self.session.execute(select(WaiterCall).where(WaiterCall.id == call_id))
        ).scalar_one_or_none()
        if call is None:
            raise NotFoundException(code="WAITER_CALL_NOT_FOUND", message="Chaqiruv topilmadi.")
        call.status = new_status
        await self.session.flush()
        await self._publish(
            channels=["waiters", "admin"],
            event="waiter.call_updated",
            data={"call_id": call.id, "status": new_status.value},
        )
        return call

    async def list_staff_orders(
        self,
        *,
        status_filter: OrderStatus | None = None,
        order_type: OrderType | None = None,
        limit: int = 200,
    ) -> list[StaffOrderRead]:
        stmt = (
            select(Order)
            .options(
                selectinload(Order.items).selectinload(OrderItem.item),
                selectinload(Order.items).selectinload(OrderItem.variant),
                selectinload(Order.space),
                selectinload(Order.booking),
            )
            .order_by(Order.created_at.desc(), Order.id.desc())
            .limit(limit)
        )
        if status_filter is not None:
            stmt = stmt.where(Order.status == status_filter)
        if order_type is not None:
            stmt = stmt.where(Order.type == order_type)
        orders = list((await self.session.execute(stmt)).scalars().all())
        return [
            StaffOrderRead(
                id=o.id,
                type=o.type,
                booking_id=o.booking_id,
                booking_start_at=o.booking.during.start_utc if o.booking else None,
                booking_guest_name=o.booking.guest_name if o.booking else None,
                space_id=o.space_id,
                space_code=o.space.code if o.space else None,
                space_name_uz=o.space.name_uz if o.space else None,
                session_id=o.session_id,
                user_id=o.user_id,
                status=o.status,
                total_tiyin=o.total_tiyin,
                payment_method=o.payment_method,
                paid=o.paid,
                notes=o.notes,
                items=[
                    StaffOrderItemRead(
                        id=li.id,
                        item_id=li.item_id,
                        item_name_uz=li.item.name_uz if li.item else f"#{li.item_id}",
                        item_unit=li.item.unit if li.item else MenuUnit.PORTION,
                        variant_id=li.variant_id,
                        variant_label=li.variant.label if li.variant else None,
                        quantity=li.quantity,
                        price_at_time_tiyin=li.price_at_time_tiyin,
                        notes=li.notes,
                    )
                    for li in o.items
                ],
                created_at=o.created_at,
            )
            for o in orders
        ]

    async def create_staff_order(
        self,
        *,
        payload: StaffOrderCreateRequest,
        staff: User,
        ip_address: str | None = None,
    ) -> Order:
        space = (
            await self.session.execute(select(Space).where(Space.id == payload.space_id))
        ).scalar_one_or_none()
        if space is None:
            raise NotFoundException(code="SPACE_NOT_FOUND", message="Joy topilmadi.")

        session_id = payload.session_id
        if session_id is None:
            active_sess = (
                await self.session.execute(
                    select(TableSession)
                    .where(
                        TableSession.space_id == space.id,
                        TableSession.closed_at.is_(None),
                    )
                    .order_by(TableSession.opened_at.desc())
                    .limit(1)
                )
            ).scalar_one_or_none()
            if active_sess is None:
                now_utc = datetime.now(UTC)
                active_sess = TableSession(
                    space_id=space.id,
                    booking_id=payload.booking_id,
                    qr_token=f"staff_{secrets.token_urlsafe(16)}",
                    opened_at=now_utc,
                    expires_at=now_utc + timedelta(hours=self.settings.qr_session_ttl_hours),
                )
                self.session.add(active_sess)
                await self.session.flush()
            session_id = active_sess.id

        order = await self.create_order(
            order_type=OrderType.DINE_IN,
            items_input=payload.items,
            booking_id=payload.booking_id,
            space_id=space.id,
            session_id=session_id,
            user=staff,
            notes=payload.notes,
        )
        await self.audit.log_action(
            actor_user_id=staff.id,
            action="order.staff_created",
            entity_type="order",
            entity_id=order.id,
            old_values=None,
            new_values={
                "space_id": space.id,
                "session_id": session_id,
                "total_tiyin": order.total_tiyin,
            },
            ip_address=ip_address,
        )
        return order

    async def list_active_sessions(self) -> list[StaffTableSessionSummary]:
        stmt = (
            select(TableSession)
            .options(
                selectinload(TableSession.space),
                selectinload(TableSession.orders),
                selectinload(TableSession.waiter_calls),
            )
            .where(TableSession.closed_at.is_(None))
            .order_by(TableSession.opened_at.desc())
        )
        sessions = list((await self.session.execute(stmt)).scalars().all())
        summaries: list[StaffTableSessionSummary] = []
        for s in sessions:
            valid_orders = [o for o in s.orders if o.status != OrderStatus.CANCELLED]
            total = sum(o.total_tiyin for o in valid_orders)
            paid = sum(o.total_tiyin for o in valid_orders if o.paid)
            open_calls = sum(1 for c in s.waiter_calls if c.status != WaiterCallStatus.RESOLVED)
            summaries.append(
                StaffTableSessionSummary(
                    id=s.id,
                    space_id=s.space_id,
                    space_code=s.space.code if s.space else str(s.space_id),
                    space_name_uz=s.space.name_uz if s.space else f"#{s.space_id}",
                    booking_id=s.booking_id,
                    opened_at=s.opened_at,
                    expires_at=s.expires_at,
                    total_tiyin=total,
                    paid_tiyin=paid,
                    unpaid_tiyin=total - paid,
                    orders_count=len(valid_orders),
                    open_calls_count=open_calls,
                )
            )
        return summaries

    async def list_waiter_calls(
        self,
        *,
        status_filter: WaiterCallStatus | None = None,
        limit: int = 100,
    ) -> list[WaiterCallDetailRead]:
        stmt = (
            select(WaiterCall)
            .options(selectinload(WaiterCall.session).selectinload(TableSession.space))
            .order_by(WaiterCall.created_at.desc(), WaiterCall.id.desc())
            .limit(limit)
        )
        if status_filter is not None:
            stmt = stmt.where(WaiterCall.status == status_filter)
        calls = list((await self.session.execute(stmt)).scalars().all())
        result: list[WaiterCallDetailRead] = []
        for c in calls:
            sp = c.session.space if c.session else None
            result.append(
                WaiterCallDetailRead(
                    id=c.id,
                    session_id=c.session_id,
                    space_id=c.session.space_id if c.session else 0,
                    space_code=sp.code if sp else "",
                    space_name_uz=sp.name_uz if sp else f"#{c.session_id}",
                    type=c.type,
                    status=c.status,
                    created_at=c.created_at,
                )
            )
        return result
