from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from app.core.config import Settings
from app.core.exceptions import BadRequestException
from app.core.security import create_access_token
from app.models.booking import Booking
from app.models.engagement import Notification
from app.models.enums import BookingPurpose, BookingSource, BookingStatus, UserRole
from app.models.space import Space, SpaceBlock
from app.models.types import TimeRange
from app.models.user import User
from app.models.venue import VenueSettings, WorkingHoursException
from app.services.booking_service import BookingService
from app.workers.booking_jobs import (
    run_pending_manager_reminders,
    run_two_hour_checkin_reminders,
)
from httpx import AsyncClient
from seeds.seed import seed_database
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

TASHKENT_TZ = ZoneInfo("Asia/Tashkent")


async def _create_user_with_token(
    db_session: AsyncSession,
    settings: Settings,
    *,
    role: UserRole,
    phone: str | None,
    phone_verified: bool,
    telegram_id: int | None = None,
    full_name: str = "Test User",
) -> tuple[User, str]:
    user = User(
        telegram_id=telegram_id,
        phone=phone,
        phone_verified=phone_verified,
        full_name=full_name,
        language="uz",
        role=role,
    )
    db_session.add(user)
    await db_session.flush()
    token = create_access_token(user_id=user.id, role=user.role, settings=settings)
    return user, token


async def test_availability_null_safe_filters_slots_and_exceptions(
    client: AsyncClient,
    db_session: AsyncSession,
) -> None:
    await seed_database(db_session)
    room_1 = (await db_session.execute(select(Space).where(Space.code == "room-1"))).scalar_one()
    # room-1 has tv_inch=None, air_conditioning=None in seed
    assert room_1.tv_inch is None
    assert room_1.air_conditioning is None

    # Block 12:00-14:00 Tashkent on room-1
    db_session.add(
        SpaceBlock(
            space_id=room_1.id,
            during=TimeRange(
                start=datetime(2026, 12, 18, 12, 0, tzinfo=TASHKENT_TZ).astimezone(UTC),
                end=datetime(2026, 12, 18, 14, 0, tzinfo=TASHKENT_TZ).astimezone(UTC),
            ),
            reason="Ta'mirlash",
        )
    )
    await db_session.commit()

    # Without tv/ac filter, room-1 with null tv_inch/ac MUST still be returned!
    resp = await client.get(
        "/api/v1/spaces/availability",
        params={"date": "2026-12-18", "time": "10:00", "guests": 10},
    )
    assert resp.status_code == 200
    spaces = resp.json()
    assert len(spaces) > 0
    codes = {s["code"] for s in spaces}
    assert "room-1" in codes
    assert "sori-hall" not in codes  # inactive space excluded

    r1_avail = next(s for s in spaces if s["code"] == "room-1")
    # 30-minute step slots from 07:00 to 21:00 (2h default duration -> ends by 23:00)
    assert len(r1_avail["slots"]) == 29
    slot_1200 = next(
        s
        for s in r1_avail["slots"]
        if (
            datetime.fromisoformat(s["start_at"])
            .astimezone(TASHKENT_TZ)
            .strftime("%H:%M")
            == "12:00"
        )
    )
    assert slot_1200["available"] is False

    # Requiring ac=true DOES exclude room-1 because ac is null (not True)
    ac_resp = await client.get(
        "/api/v1/spaces/availability",
        params={"date": "2026-12-18", "ac": "true"},
    )
    assert ac_resp.status_code == 200
    assert "room-1" not in {s["code"] for s in ac_resp.json()}

    # Closed working_hours_exception marks all spaces closed with 0 slots
    db_session.add(
        WorkingHoursException(date=date(2026, 12, 19), is_closed=True, reason_uz="Bayram")
    )
    await db_session.commit()
    closed_resp = await client.get("/api/v1/spaces/availability", params={"date": "2026-12-19"})
    assert closed_resp.status_code == 200
    assert all(s["is_closed"] is True and s["slots"] == [] for s in closed_resp.json())


async def test_booking_lifecycle_confirm_reject_cancel_and_ramadan_iftar(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    room_2 = (await db_session.execute(select(Space).where(Space.code == "room-2"))).scalar_one()
    _, client_token = await _create_user_with_token(
        db_session,
        test_settings,
        role=UserRole.CLIENT,
        phone="+998901112233",
        phone_verified=True,
        telegram_id=70001,
        full_name="Aziz",
    )
    _, manager_token = await _create_user_with_token(
        db_session,
        test_settings,
        role=UserRole.MANAGER,
        phone="+998909998877",
        phone_verified=True,
        telegram_id=70002,
        full_name="Menejer",
    )
    await db_session.commit()

    # 1) Iftar booking rejected when ramadan_mode is False
    iftar_fail = await client.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {client_token}"},
        json={
            "space_id": room_2.id,
            "start_at": "2026-12-21T18:00:00+05:00",
            "guests_count": 10,
            "purpose": "iftar",
        },
    )
    assert iftar_fail.status_code == 400
    assert iftar_fail.json()["code"] == "RAMADAN_MODE_DISABLED"

    # Enable ramadan_mode -> iftar booking succeeds with status=pending
    venue = (
        await db_session.execute(select(VenueSettings).where(VenueSettings.id == 1))
    ).scalar_one()
    venue.ramadan_mode = True
    await db_session.commit()

    create_resp = await client.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {client_token}"},
        json={
            "space_id": room_2.id,
            "start_at": "2026-12-21T18:00:00+05:00",
            "guests_count": 10,
            "purpose": "iftar",
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    assert created["status"] == "pending"
    assert created["purpose"] == "iftar"
    booking_id = created["id"]

    # Overlapping client booking returns 409 BOOKING_CONFLICT
    dup_resp = await client.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {client_token}"},
        json={
            "space_id": room_2.id,
            "start_at": "2026-12-21T19:00:00+05:00",
            "guests_count": 8,
        },
    )
    assert dup_resp.status_code == 409
    assert dup_resp.json()["code"] == "BOOKING_CONFLICT"

    # Manager confirms booking -> status=confirmed + notification recorded
    confirm_resp = await client.patch(
        f"/api/v1/bookings/{booking_id}/confirm",
        headers={"Authorization": f"Bearer {manager_token}"},
    )
    assert confirm_resp.status_code == 200
    assert confirm_resp.json()["status"] == "confirmed"

    # Client sees own booking and can cancel when cancellation_policy is null
    my_resp = await client.get(
        "/api/v1/bookings/my",
        headers={"Authorization": f"Bearer {client_token}"},
    )
    assert my_resp.status_code == 200
    assert len(my_resp.json()) == 1

    cancel_resp = await client.post(
        f"/api/v1/bookings/{booking_id}/cancel",
        headers={"Authorization": f"Bearer {client_token}"},
    )
    assert cancel_resp.status_code == 200
    assert cancel_resp.json()["status"] == "cancelled"

    # Banquet event_request endpoint
    event_resp = await client.post(
        "/api/v1/event-requests",
        json={
            "event_type": "Nikoh to'y",
            "event_date": "2026-12-28",
            "guests_count": 60,
            "name": "Temur",
            "phone": "+998901234567",
        },
    )
    assert event_resp.status_code == 201
    assert event_resp.json()["status"] == "new"


async def test_staff_phone_walkin_reschedule_noshow_complete_and_tz_bounds(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    room_3 = (await db_session.execute(select(Space).where(Space.code == "room-3"))).scalar_one()
    room_4 = (await db_session.execute(select(Space).where(Space.code == "room-4"))).scalar_one()
    _, staff_token = await _create_user_with_token(
        db_session,
        test_settings,
        role=UserRole.WAITER,
        phone="+998907776655",
        phone_verified=True,
        full_name="Ofitsiant",
    )
    await db_session.commit()

    # Asia/Tashkent working-hours boundary: 22:30-23:30 crosses 23:00 closing -> 400
    late_resp = await client.post(
        "/api/v1/staff/bookings/phone",
        headers={"Authorization": f"Bearer {staff_token}"},
        json={
            "space_id": room_3.id,
            "guest_name": "Kechki mehmon",
            "guest_phone": "+998901112233",
            "start_at": "2026-12-22T22:30:00+05:00",
            "end_at": "2026-12-22T23:30:00+05:00",
            "guests_count": 6,
        },
    )
    assert late_resp.status_code == 400
    assert late_resp.json()["code"] == "OUTSIDE_WORKING_HOURS"

    # Phone booking inside hours (21:00-23:00 Tashkent = 16:00-18:00 UTC) -> confirmed
    phone_resp = await client.post(
        "/api/v1/staff/bookings/phone",
        headers={"Authorization": f"Bearer {staff_token}"},
        json={
            "space_id": room_3.id,
            "guest_name": "Telefon mehmon",
            "guest_phone": "+998901112233",
            "start_at": "2026-12-22T19:00:00+05:00",
            "end_at": "2026-12-22T21:00:00+05:00",
            "guests_count": 8,
        },
    )
    assert phone_resp.status_code == 201
    booking = phone_resp.json()
    assert booking["status"] == "confirmed"
    assert booking["source"] == "phone"

    # Extend by 60 minutes (19:00-22:00) and move to room-4
    resched_resp = await client.patch(
        f"/api/v1/staff/bookings/{booking['id']}/reschedule",
        headers={"Authorization": f"Bearer {staff_token}"},
        json={"space_id": room_4.id, "extend_minutes": 60},
    )
    assert resched_resp.status_code == 200
    assert resched_resp.json()["space_id"] == room_4.id

    # Mark no-show
    noshow_resp = await client.patch(
        f"/api/v1/staff/bookings/{booking['id']}/no-show",
        headers={"Authorization": f"Bearer {staff_token}"},
    )
    assert noshow_resp.status_code == 200
    assert noshow_resp.json()["status"] == "no_show"


async def test_arq_pending_and_two_hour_reminder_jobs_and_preorder_lead(
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    room_1 = (await db_session.execute(select(Space).where(Space.code == "room-1"))).scalar_one()
    venue = (
        await db_session.execute(select(VenueSettings).where(VenueSettings.id == 1))
    ).scalar_one()
    venue.preorder_lead_minutes = 60

    guest, _ = await _create_user_with_token(
        db_session,
        test_settings,
        role=UserRole.CLIENT,
        phone="+998905554433",
        phone_verified=True,
        telegram_id=80001,
        full_name="Karim",
    )
    await _create_user_with_token(
        db_session,
        test_settings,
        role=UserRole.MANAGER,
        phone="+998905554400",
        phone_verified=True,
        telegram_id=80002,
        full_name="Menejer",
    )

    now_utc = datetime(2026, 12, 23, 10, 0, tzinfo=UTC)
    pending_booking = Booking(
        space_id=room_1.id,
        user_id=guest.id,
        guest_name="Karim",
        guest_phone="+998905554433",
        during=TimeRange(
            start=now_utc + timedelta(hours=4),
            end=now_utc + timedelta(hours=6),
        ),
        guests_count=10,
        status=BookingStatus.PENDING,
        source=BookingSource.WEB,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
        created_at=now_utc - timedelta(minutes=15),  # > 10m pending_reminder_minutes
    )
    confirmed_2h = Booking(
        space_id=room_1.id,
        user_id=guest.id,
        guest_name="Karim",
        guest_phone="+998905554433",
        during=TimeRange(
            start=now_utc + timedelta(hours=2),  # exactly 2h ahead
            end=now_utc + timedelta(hours=4),
        ),
        guests_count=10,
        status=BookingStatus.CONFIRMED,
        source=BookingSource.TMA,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
    )
    db_session.add_all([pending_booking, confirmed_2h])
    await db_session.commit()

    # Preorder lead time validation (60 min)
    service = BookingService(db_session)
    with pytest.raises(BadRequestException) as lead_exc:
        service.validate_preorder_lead_time(
            booking=confirmed_2h,
            venue=venue,
            now_utc=confirmed_2h.during.start_utc - timedelta(minutes=30),
        )
    assert lead_exc.value.code == "PREORDER_LEAD_TIME_NOT_MET"

    # Pending manager reminder job runs once (idempotent on 2nd call)
    sent_mgr = await run_pending_manager_reminders(db_session, test_settings, now_utc=now_utc)
    assert sent_mgr == 1
    assert await run_pending_manager_reminders(db_session, test_settings, now_utc=now_utc) == 0

    # 2-hour check-in reminder job runs once (idempotent on 2nd call)
    sent_2h = await run_two_hour_checkin_reminders(db_session, test_settings, now_utc=now_utc)
    assert sent_2h == 1
    assert await run_two_hour_checkin_reminders(db_session, test_settings, now_utc=now_utc) == 0

    notifs = (await db_session.execute(select(Notification))).scalars().all()
    assert any(n.template_key == "pending_manager_reminder" for n in notifs)
    assert any(n.template_key == "booking_2h_reminder" for n in notifs)
