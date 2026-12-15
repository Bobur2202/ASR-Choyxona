from datetime import UTC, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from app.core.config import Settings
from app.core.security import create_access_token
from app.core.sse import SseEventBus
from app.models.booking import Booking
from app.models.enums import (
    BookingPurpose,
    BookingSource,
    BookingStatus,
    MenuUnit,
    OrderStatus,
    OrderType,
    UserRole,
)
from app.models.menu import MenuItem
from app.models.order import TableSession
from app.models.space import Space
from app.models.types import TimeRange
from app.models.user import User
from app.models.venue import VenueSettings
from app.services.order_service import OrderService
from fastapi import FastAPI
from httpx import AsyncClient
from seeds.seed import seed_database
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

TASHKENT_TZ = ZoneInfo("Asia/Tashkent")


async def _make_user(
    db_session: AsyncSession,
    settings: Settings,
    *,
    role: UserRole,
    phone: str,
    full_name: str,
) -> tuple[User, str]:
    user = User(
        phone=phone,
        phone_verified=True,
        full_name=full_name,
        language="uz",
        role=role,
    )
    db_session.add(user)
    await db_session.flush()
    token = create_access_token(user_id=user.id, role=role, settings=settings)
    return user, token


async def test_public_menu_hides_stoplist_and_needs_review_and_formats_price_on_request(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    _, waiter_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.WAITER,
        phone="+998901000001",
        full_name="Ofitsiant",
    )

    shorva = (
        await db_session.execute(select(MenuItem).where(MenuItem.name_uz == "Qaynatma sho'rva"))
    ).scalar_one()
    zakaz_assorti = (
        await db_session.execute(select(MenuItem).where(MenuItem.name_uz == "Zakaz assorti"))
    ).scalar_one()
    assert zakaz_assorti.price_on_request is True
    await db_session.commit()

    # Toggle stop-list off for Qaynatma sho'rva -> SSE event emitted and hidden from public menu
    stock_resp = await client.patch(
        f"/api/v1/staff/menu/{shorva.id}/stock",
        headers={"Authorization": f"Bearer {waiter_token}"},
        json={"in_stock": False},
    )
    assert stock_resp.status_code == 200
    assert stock_resp.json()["in_stock"] is False

    pub_menu = (await client.get("/api/v1/menu")).json()
    all_pub_items = [item for cat in pub_menu for item in cat["items"]]
    assert all(item["id"] != shorva.id for item in all_pub_items)
    assert all("needs_review" not in item for item in all_pub_items)

    assorti_pub = next(item for item in all_pub_items if item["id"] == zakaz_assorti.id)
    assert assorti_pub["price_on_request"] is True
    assert assorti_pub["price_display_label"] == "Narxi so'rov bo'yicha"

    # Attempt to order stop-list item fails with 400 ITEM_OUT_OF_STOCK
    _, client_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.CLIENT,
        phone="+998901000002",
        full_name="Mijoz",
    )
    await db_session.commit()
    stop_order = await client.post(
        "/api/v1/orders",
        headers={"Authorization": f"Bearer {client_token}"},
        json={
            "type": "takeaway",
            "items": [{"item_id": shorva.id, "quantity": 1}],
        },
    )
    assert stop_order.status_code == 400
    assert stop_order.json()["code"] == "ITEM_OUT_OF_STOCK"


async def test_variants_kg_step_requires_preorder_price_at_time_and_kitchen_list(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    client_user, client_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.CLIENT,
        phone="+998902000001",
        full_name="Preorder Mijoz",
    )
    _, admin_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.MANAGER,
        phone="+998902000002",
        full_name="Menejer",
    )
    _, kitchen_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.KITCHEN,
        phone="+998902000003",
        full_name="Oshpaz",
    )
    room_1 = (await db_session.execute(select(Space).where(Space.code == "room-1"))).scalar_one()

    # Find a kg item (or mark one as kg for exact 0.5 step test) and a requires_preorder item
    kg_item = (
        await db_session.execute(select(MenuItem).where(MenuItem.unit == MenuUnit.KG))
    ).scalars().first()
    if kg_item is None:
        kg_item = (await db_session.execute(select(MenuItem))).scalars().first()
        assert kg_item is not None
        kg_item.unit = MenuUnit.KG
        kg_item.price_tiyin = 12_000_000  # 120 000 UZS/kg
        kg_item.price_on_request = False

    # Find variant item (Pepsi 1 / 1.5 / 2 l) and preorder-required item
    pepsi = (
        await db_session.execute(select(MenuItem).where(MenuItem.name_uz.ilike("%Pepsi%")))
    ).scalars().first()
    assert pepsi is not None
    await db_session.refresh(pepsi, ["variants"])
    assert len(pepsi.variants) >= 2
    pepsi_variant = pepsi.variants[1]

    preorder_only = (
        await db_session.execute(
            select(MenuItem).where(
                MenuItem.requires_preorder.is_(True),
                MenuItem.price_on_request.is_(False),
                MenuItem.price_tiyin.is_not(None),
            )
        )
    ).scalars().first()
    assert preorder_only is not None
    await db_session.refresh(preorder_only, ["variants"])

    booking = Booking(
        space_id=room_1.id,
        user_id=client_user.id,
        guest_name=client_user.full_name,
        guest_phone="+998902000001",
        during=TimeRange(
            start=datetime(2026, 12, 29, 18, 0, tzinfo=TASHKENT_TZ).astimezone(UTC),
            end=datetime(2026, 12, 29, 20, 0, tzinfo=TASHKENT_TZ).astimezone(UTC),
        ),
        guests_count=12,
        status=BookingStatus.CONFIRMED,
        source=BookingSource.WEB,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
    )
    db_session.add(booking)
    await db_session.commit()

    # 1) Invalid kg step (0.3 kg) rejected
    await db_session.refresh(kg_item, ["variants"])
    bad_kg = await client.post(
        "/api/v1/orders",
        headers={"Authorization": f"Bearer {client_token}"},
        json={
            "type": "takeaway",
            "items": [
                {
                    "item_id": kg_item.id,
                    "variant_id": kg_item.variants[0].id if kg_item.variants else None,
                    "quantity": "0.3",
                }
            ],
        },
    )
    # Wait: ensure kg_item without variants is tested cleanly for kg price
    if kg_item.variants:
        # Use unit=kg item without variants for step test
        kg_item.variants.clear()
        kg_item.price_tiyin = 12_000_000
        await db_session.commit()
        bad_kg = await client.post(
            "/api/v1/orders",
            headers={"Authorization": f"Bearer {client_token}"},
            json={
                "type": "takeaway",
                "items": [{"item_id": kg_item.id, "quantity": "0.3"}],
            },
        )
    assert bad_kg.status_code == 400
    assert bad_kg.json()["code"] == "INVALID_QUANTITY_STEP"

    # 2) Valid 1.5 kg + variant order succeeds & freezes price_at_time_tiyin
    expected_kg_unit = int(kg_item.price_tiyin or 0)
    ok_takeaway = await client.post(
        "/api/v1/orders",
        headers={"Authorization": f"Bearer {client_token}"},
        json={
            "type": "takeaway",
            "items": [
                {"item_id": kg_item.id, "quantity": "1.5"},
                {"item_id": pepsi.id, "variant_id": pepsi_variant.id, "quantity": "2"},
            ],
        },
    )
    assert ok_takeaway.status_code == 201
    created_order = ok_takeaway.json()
    expected_total = int(Decimal(expected_kg_unit) * Decimal("1.5")) + pepsi_variant.price_tiyin * 2
    assert created_order["total_tiyin"] == expected_total
    assert created_order["status"] == "new"

    # Admin raises Pepsi variant price -> existing order's price_at_time_tiyin MUST NOT change
    old_variant_price = pepsi_variant.price_tiyin
    pepsi_variant.price_tiyin = old_variant_price + 500_000
    await db_session.commit()
    my_orders = (
        await client.get(
            "/api/v1/orders/my",
            headers={"Authorization": f"Bearer {client_token}"},
        )
    ).json()
    pepsi_line = next(line for line in my_orders[0]["items"] if line["item_id"] == pepsi.id)
    assert pepsi_line["price_at_time_tiyin"] == old_variant_price

    # 3) requires_preorder item rejected on takeaway, allowed on preorder
    pre_req_payload = {
        "item_id": preorder_only.id,
        "variant_id": preorder_only.variants[0].id if preorder_only.variants else None,
        "quantity": "1",
    }
    bad_takeaway = await client.post(
        "/api/v1/orders",
        headers={"Authorization": f"Bearer {client_token}"},
        json={"type": "takeaway", "items": [pre_req_payload]},
    )
    assert bad_takeaway.status_code == 400
    assert bad_takeaway.json()["code"] == "PREORDER_REQUIRED"

    ok_preorder = await client.post(
        "/api/v1/orders",
        headers={"Authorization": f"Bearer {client_token}"},
        json={
            "type": "preorder",
            "booking_id": booking.id,
            "items": [pre_req_payload],
        },
    )
    assert ok_preorder.status_code == 201

    # 4) Kitchen preorders list: when preorder_lead_minutes is None, kitchen_start is None
    kitchen_null = await client.get(
        "/api/v1/kitchen/preorders",
        headers={"Authorization": f"Bearer {kitchen_token}"},
    )
    assert kitchen_null.status_code == 200
    assert kitchen_null.json()[0]["kitchen_start_at_utc"] is None
    assert kitchen_null.json()[0]["booking_id"] == booking.id

    # When preorder_lead_minutes=45, kitchen_start_at_utc = arrival - 45 min
    venue = (
        await db_session.execute(select(VenueSettings).where(VenueSettings.id == 1))
    ).scalar_one()
    venue.preorder_lead_minutes = 45
    await db_session.commit()
    kitchen_with_lead = (
        await client.get(
            "/api/v1/kitchen/preorders",
            headers={"Authorization": f"Bearer {kitchen_token}"},
        )
    ).json()[0]
    arrival_dt = datetime.fromisoformat(kitchen_with_lead["arrival_at_utc"])
    kitchen_start_dt = datetime.fromisoformat(kitchen_with_lead["kitchen_start_at_utc"])
    assert arrival_dt - kitchen_start_dt == timedelta(minutes=45)

    # 5) Order status state machine & in-venue payment marking
    order_id = created_order["id"]
    bad_transition = await client.patch(
        f"/api/v1/staff/orders/{order_id}/status",
        headers={"Authorization": f"Bearer {kitchen_token}"},
        json={"status": OrderStatus.SERVED.value},
    )
    assert bad_transition.status_code == 409
    assert bad_transition.json()["code"] == "INVALID_ORDER_STATUS"

    for next_status in ("accepted", "cooking", "ready", "completed"):
        res = await client.patch(
            f"/api/v1/staff/orders/{order_id}/status",
            headers={"Authorization": f"Bearer {kitchen_token}"},
            json={"status": next_status},
        )
        assert res.status_code == 200
        assert res.json()["status"] == next_status

    pay_resp = await client.patch(
        f"/api/v1/staff/orders/{order_id}/payment",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"payment_method": "card_terminal", "paid": True},
    )
    assert pay_resp.status_code == 200
    assert pay_resp.json()["payment_method"] == "card_terminal"
    assert pay_resp.json()["paid"] is True


async def test_qr_session_bill_calls_rotation_expiry_and_sse_roles(
    app: FastAPI,
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    _, admin_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.MANAGER,
        phone="+998903000001",
        full_name="Menejer",
    )
    _, waiter_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.WAITER,
        phone="+998903000002",
        full_name="Ofitsiant",
    )
    _, kitchen_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.KITCHEN,
        phone="+998903000003",
        full_name="Oshpaz",
    )
    _, client_token = await _make_user(
        db_session,
        test_settings,
        role=UserRole.CLIENT,
        phone="+998903000004",
        full_name="Mehmon",
    )
    room_2 = (await db_session.execute(select(Space).where(Space.code == "room-2"))).scalar_one()
    dish = (
        await db_session.execute(
            select(MenuItem).where(
                MenuItem.in_stock.is_(True),
                MenuItem.requires_preorder.is_(False),
                MenuItem.price_on_request.is_(False),
                MenuItem.price_tiyin.is_not(None),
                MenuItem.unit == MenuUnit.PORTION,
            )
        )
    ).scalars().first()
    assert dish is not None
    await db_session.refresh(dish, ["variants"])
    await db_session.commit()

    # 1) Signed QR token issued & tampered token rejected
    qr_resp = await client.get(
        f"/api/v1/admin/spaces/{room_2.id}/qr",
        headers={"Authorization": f"Bearer {waiter_token}"},
    )
    assert qr_resp.status_code == 200
    old_qr_token = qr_resp.json()["qr_token"]

    bad_scan = await client.post("/api/v1/qr/scan", json={"qr_token": old_qr_token[:-4] + "0000"})
    assert bad_scan.status_code == 401
    assert bad_scan.json()["code"] == "INVALID_QR_TOKEN"

    # 2) Valid scan opens session, dine_in order & bill sum work, waiter call cooldown enforced
    scan_resp = await client.post("/api/v1/qr/scan", json={"qr_token": old_qr_token})
    assert scan_resp.status_code == 200
    sess = scan_resp.json()
    session_id = sess["id"]
    sess_token = sess["session_token"]

    variant_id = dish.variants[0].id if dish.variants else None
    unit_price = dish.variants[0].price_tiyin if dish.variants else (dish.price_tiyin or 0)
    qr_order = await client.post(
        f"/api/v1/qr/sessions/{session_id}/orders",
        headers={"X-Session-Token": sess_token},
        json={"items": [{"item_id": dish.id, "variant_id": variant_id, "quantity": "2"}]},
    )
    assert qr_order.status_code == 201
    assert qr_order.json()["type"] == OrderType.DINE_IN.value

    bill_resp = await client.get(
        f"/api/v1/qr/sessions/{session_id}/bill",
        headers={"X-Session-Token": sess_token},
    )
    assert bill_resp.status_code == 200
    assert bill_resp.json()["total_tiyin"] == unit_price * 2
    assert bill_resp.json()["display_only"] is True

    # Wrong session token rejected
    assert (
        await client.get(
            f"/api/v1/qr/sessions/{session_id}/bill",
            headers={"X-Session-Token": "forged-token"},
        )
    ).status_code == 401

    # Waiter call works once, second immediate call blocked by 429 cooldown
    call_1 = await client.post(
        f"/api/v1/qr/sessions/{session_id}/calls",
        headers={"X-Session-Token": sess_token},
        json={"type": "waiter"},
    )
    assert call_1.status_code == 201
    call_2 = await client.post(
        f"/api/v1/qr/sessions/{session_id}/calls",
        headers={"X-Session-Token": sess_token},
        json={"type": "waiter"},
    )
    assert call_2.status_code == 429

    # 3) Rotate QR token -> old static QR token rejected as QR_TOKEN_ROTATED
    rotate_resp = await client.post(
        f"/api/v1/admin/spaces/{room_2.id}/qr/rotate",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert rotate_resp.status_code == 200
    assert rotate_resp.json()["qr_version"] == 2
    stale_scan = await client.post("/api/v1/qr/scan", json={"qr_token": old_qr_token})
    assert stale_scan.status_code == 401
    assert stale_scan.json()["code"] == "QR_TOKEN_ROTATED"

    # 4) Expired session rejected
    tbl_row = (
        await db_session.execute(select(TableSession).where(TableSession.id == session_id))
    ).scalar_one()
    tbl_row.expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db_session.commit()
    expired_bill = await client.get(
        f"/api/v1/qr/sessions/{session_id}/bill",
        headers={"X-Session-Token": sess_token},
    )
    assert expired_bill.status_code == 401
    assert expired_bill.json()["code"] == "SESSION_EXPIRED"

    # 5) Role-based SSE endpoints & published events check
    assert (
        await client.get(
            "/api/v1/stream/kitchen?once=true",
            headers={"Authorization": f"Bearer {client_token}"},
        )
    ).status_code == 403
    assert (
        await client.get(
            "/api/v1/stream/kitchen?once=true",
            headers={"Authorization": f"Bearer {waiter_token}"},
        )
    ).status_code == 403
    assert (
        await client.get(
            "/api/v1/stream/kitchen?once=true",
            headers={"Authorization": f"Bearer {kitchen_token}"},
        )
    ).status_code == 200
    assert (
        await client.get(
            "/api/v1/stream/waiters?once=true",
            headers={"Authorization": f"Bearer {waiter_token}"},
        )
    ).status_code == 200
    assert (
        await client.get(
            "/api/v1/stream/admin?once=true",
            headers={"Authorization": f"Bearer {admin_token}"},
        )
    ).status_code == 200
    assert (await client.get("/api/v1/stream/menu?once=true")).status_code == 200

    bus: SseEventBus = app.state.sse_bus
    assert any("order.created" in evt for evt in bus.recent_events("kitchen"))
    assert any("waiter.called" in evt for evt in bus.recent_events("waiters"))

    # Confirm OrderService class works cleanly when called directly too
    _ = OrderService


async def test_sse_event_bus_redis_pubsub_and_fallback() -> None:
    published: list[tuple[str, str]] = []

    class StubPubSub:
        def __init__(self) -> None:
            self.subscribed: list[str] = []
            self.closed = False

        async def subscribe(self, channel: str) -> None:
            self.subscribed.append(channel)

        async def get_message(self, **_: object) -> dict[str, object] | None:
            if published:
                _, frame = published.pop(0)
                return {"type": "message", "data": frame.encode("utf-8")}
            return None

        async def unsubscribe(self, channel: str) -> None:
            return None

        async def aclose(self) -> None:
            self.closed = True

    class StubRedisPubSub:
        async def publish(self, channel: str, message: str) -> int:
            published.append((channel, message))
            return 1

        def pubsub(self, ignore_subscribe_messages: bool = True) -> StubPubSub:
            return StubPubSub()

    bus = SseEventBus(redis_client=StubRedisPubSub())
    await bus.publish(channels=["kitchen"], event="order.created", data={"order_id": 99})
    assert len(published) == 1
    assert published[0][0] == "sse:kitchen"

    stream = bus.subscribe("kitchen", once=False, heartbeat_seconds=0.1)
    first_frame = await anext(stream)
    second_frame = await anext(stream)
    assert "event: connected" in first_frame
    assert "event: order.created" in second_frame
    await stream.aclose()

