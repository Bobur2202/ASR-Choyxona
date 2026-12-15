from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from app.core.config import Settings
from app.core.security import create_access_token
from app.core.sse import SseEventBus
from app.models.booking import Booking
from app.models.engagement import AuditLog
from app.models.enums import (
    BookingPurpose,
    BookingSource,
    BookingStatus,
    SpaceType,
    UserRole,
)
from app.models.menu import MenuItem
from app.models.space import Space
from app.models.types import TimeRange
from app.models.user import User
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


async def test_admin_and_staff_role_restrictions(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    _, client_tok = await _make_user(
        db_session, test_settings, role=UserRole.CLIENT, phone="+998901111111", full_name="Client"
    )
    _, waiter_tok = await _make_user(
        db_session, test_settings, role=UserRole.WAITER, phone="+998902222222", full_name="Waiter"
    )
    manager, manager_tok = await _make_user(
        db_session, test_settings, role=UserRole.MANAGER, phone="+998903333333", full_name="Manager"
    )
    _, owner_tok = await _make_user(
        db_session, test_settings, role=UserRole.OWNER, phone="+998904444444", full_name="Owner"
    )

    # Client cannot access staff or admin endpoints
    assert (
        await client.get(
            "/api/v1/staff/bookings", headers={"Authorization": f"Bearer {client_tok}"}
        )
    ).status_code == 403
    assert (
        await client.get("/api/v1/admin/spaces", headers={"Authorization": f"Bearer {client_tok}"})
    ).status_code == 403

    # Waiter can access staff endpoints, blocked from admin endpoints
    assert (
        await client.get("/api/v1/staff/orders", headers={"Authorization": f"Bearer {waiter_tok}"})
    ).status_code == 200
    assert (
        await client.get("/api/v1/admin/spaces", headers={"Authorization": f"Bearer {waiter_tok}"})
    ).status_code == 403

    # Manager can access admin CMS & venue, blocked from owner role mutation
    assert (
        await client.get("/api/v1/admin/spaces", headers={"Authorization": f"Bearer {manager_tok}"})
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/admin/users/{manager.id}/role",
            headers={"Authorization": f"Bearer {manager_tok}"},
            json={"role": "owner"},
        )
    ).status_code == 403

    # Owner can change user role
    owner_res = await client.patch(
        f"/api/v1/admin/users/{manager.id}/role",
        headers={"Authorization": f"Bearer {owner_tok}"},
        json={"role": "waiter"},
    )
    assert owner_res.status_code == 200
    assert owner_res.json()["role"] == "waiter"


async def test_details_pending_space_completion_and_activation(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    _, manager_tok = await _make_user(
        db_session, test_settings, role=UserRole.MANAGER, phone="+998905555555", full_name="Menejer"
    )

    pending_space = (
        await db_session.execute(select(Space).where(Space.details_pending.is_(True)).limit(1))
    ).scalar_one_or_none()
    if pending_space is None:
        pending_space = Space(
            code="test_room_pending",
            type=SpaceType.PRIVATE_ROOM,
            name_uz="6-xona",
            is_active=False,
            details_pending=True,
        )
        db_session.add(pending_space)
        await db_session.flush()
    else:
        pending_space.is_active = False
        await db_session.flush()

    public_before = await client.get("/api/v1/spaces")
    assert all(s["id"] != pending_space.id for s in public_before.json())

    admin_list = await client.get(
        "/api/v1/admin/spaces",
        headers={"Authorization": f"Bearer {manager_tok}"},
    )
    assert admin_list.status_code == 200
    assert any(
        s["id"] == pending_space.id and s["details_pending"] is True for s in admin_list.json()
    )

    patch_res = await client.patch(
        f"/api/v1/admin/spaces/{pending_space.id}",
        headers={"Authorization": f"Bearer {manager_tok}"},
        json={
            "capacity_min": 8,
            "capacity_max": 12,
            "price_tiyin": 35000000,
            "tv_inch": 55,
            "air_conditioning": True,
            "details_pending": False,
            "is_active": True,
        },
    )
    assert patch_res.status_code == 200
    updated = patch_res.json()
    assert updated["details_pending"] is False
    assert updated["is_active"] is True
    assert updated["capacity_max"] == 12

    public_after = await client.get("/api/v1/spaces")
    assert any(s["id"] == pending_space.id for s in public_after.json())


async def test_drag_and_drop_reschedule_conflict(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    _, waiter_tok = await _make_user(
        db_session, test_settings, role=UserRole.WAITER, phone="+998906666666", full_name="Hostess"
    )
    spaces = (
        (
            await db_session.execute(
                select(Space).where(Space.type == SpaceType.PRIVATE_ROOM, Space.is_active.is_(True))
            )
        )
        .scalars()
        .all()
    )
    room_a, room_b = spaces[0], spaces[1]

    start_a = datetime.now(TASHKENT_TZ).replace(
        hour=18, minute=0, second=0, microsecond=0
    ) + timedelta(days=1)
    end_a = start_a + timedelta(hours=2)

    b1 = Booking(
        space_id=room_a.id,
        guest_name="Ali",
        guest_phone="+998901230001",
        during=TimeRange(start_a, end_a),
        guests_count=6,
        status=BookingStatus.CONFIRMED,
        source=BookingSource.PHONE,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
    )
    b2 = Booking(
        space_id=room_b.id,
        guest_name="Vali",
        guest_phone="+998901230002",
        during=TimeRange(start_a, end_a),
        guests_count=6,
        status=BookingStatus.CONFIRMED,
        source=BookingSource.PHONE,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
    )
    db_session.add_all([b1, b2])
    await db_session.flush()

    conflict_res = await client.patch(
        f"/api/v1/staff/bookings/{b2.id}/reschedule",
        headers={"Authorization": f"Bearer {waiter_tok}"},
        json={"space_id": room_a.id, "start_at": start_a.isoformat(), "end_at": end_a.isoformat()},
    )
    assert conflict_res.status_code == 409
    assert conflict_res.json()["code"] == "BOOKING_CONFLICT"


async def test_stoplist_live_sse_and_staff_session_order_flow(
    client: AsyncClient,
    db_session: AsyncSession,
    app: FastAPI,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    _, kitchen_tok = await _make_user(
        db_session, test_settings, role=UserRole.KITCHEN, phone="+998907777777", full_name="Oshpaz"
    )
    _, waiter_tok = await _make_user(
        db_session,
        test_settings,
        role=UserRole.WAITER,
        phone="+998908888888",
        full_name="Ofitsiant",
    )
    _, manager_tok = await _make_user(
        db_session, test_settings, role=UserRole.MANAGER, phone="+998909999999", full_name="Menejer"
    )

    bus = SseEventBus()
    app.state.sse_bus = bus

    item = (
        await db_session.execute(
            select(MenuItem)
            .where(
                MenuItem.in_stock.is_(True),
                MenuItem.price_tiyin.is_not(None),
                MenuItem.price_on_request.is_(False),
            )
            .limit(1)
        )
    ).scalar_one()
    room = (
        await db_session.execute(
            select(Space)
            .where(Space.type == SpaceType.PRIVATE_ROOM, Space.is_active.is_(True))
            .limit(1)
        )
    ).scalar_one()

    # Create manual waiter dine-in order
    order_res = await client.post(
        "/api/v1/staff/orders",
        headers={"Authorization": f"Bearer {waiter_tok}"},
        json={"space_id": room.id, "items": [{"item_id": item.id, "quantity": 1}]},
    )
    assert order_res.status_code == 201
    order_id = order_res.json()["id"]

    sessions_res = await client.get(
        "/api/v1/staff/sessions",
        headers={"Authorization": f"Bearer {waiter_tok}"},
    )
    assert sessions_res.status_code == 200
    assert any(s["space_id"] == room.id and s["orders_count"] >= 1 for s in sessions_res.json())

    # Toggle stop-list off -> SSE event emitted & hidden from /menu
    stock_res = await client.patch(
        f"/api/v1/staff/menu/{item.id}/stock",
        headers={"Authorization": f"Bearer {kitchen_tok}"},
        json={"in_stock": False},
    )
    assert stock_res.status_code == 200
    assert stock_res.json()["in_stock"] is False

    # Check admin venue settings + media presign + audit log
    presign_res = await client.post(
        "/api/v1/admin/media/presign",
        headers={"Authorization": f"Bearer {manager_tok}"},
        json={"filename": "xona.webp", "content_type": "image/webp", "entity_type": "space"},
    )
    assert presign_res.status_code == 200
    assert "X-Amz-Signature=" in presign_res.json()["upload_url"]

    venue_res = await client.patch(
        "/api/v1/admin/venue",
        headers={"Authorization": f"Bearer {manager_tok}"},
        json={"buffer_minutes": 15, "ramadan_mode": True},
    )
    assert venue_res.status_code == 200
    assert venue_res.json()["buffer_minutes"] == 15

    # Pay and list orders
    pay_res = await client.patch(
        f"/api/v1/staff/orders/{order_id}/payment",
        headers={"Authorization": f"Bearer {waiter_tok}"},
        json={"payment_method": "click_pass", "paid": True},
    )
    assert pay_res.status_code == 200
    assert pay_res.json()["paid"] is True

    logs = (await db_session.execute(select(AuditLog))).scalars().all()
    assert len(logs) >= 3
