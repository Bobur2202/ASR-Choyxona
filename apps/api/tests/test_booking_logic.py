import asyncio
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from app.core.config import Settings
from app.core.exceptions import BadRequestException, ConflictException
from app.core.security import create_access_token
from app.models.booking import Booking
from app.models.enums import (
    BookingMode,
    BookingPurpose,
    BookingSource,
    BookingStatus,
    EventRequestStatus,
    UserRole,
)
from app.models.space import Space, SpaceBlock, SpaceUnit
from app.models.types import TimeRange
from app.models.user import User
from app.models.venue import VenueSettings, WorkingHoursException
from app.services.booking_service import BookingService
from httpx import AsyncClient
from seeds.seed import seed_database
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.schema import CreateTable

TASHKENT_TZ = ZoneInfo("Asia/Tashkent")


async def test_exclusive_parallel_bookings_reject_second(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        await seed_database(session)
        room_1 = (await session.execute(select(Space).where(Space.code == "room-1"))).scalar_one()
        room_1_id = room_1.id
        await session.commit()

    start = datetime(2026, 12, 10, 12, 0, tzinfo=TASHKENT_TZ)
    end = datetime(2026, 12, 10, 15, 0, tzinfo=TASHKENT_TZ)

    async def attempt(guest: str) -> Booking:
        async with session_factory() as s:
            service = BookingService(s)
            booking = await service.create_booking(
                space_id=room_1_id,
                guest_name=guest,
                guest_phone="+998901112233",
                start_at=start,
                end_at=end,
                guests_count=16,
                source=BookingSource.WEB,
            )
            await s.commit()
            return booking

    results = await asyncio.gather(
        attempt("Ali"),
        attempt("Vali"),
        return_exceptions=True,
    )

    successes = [r for r in results if isinstance(r, Booking)]
    conflicts = [r for r in results if isinstance(r, ConflictException)]
    assert len(successes) == 1
    assert len(conflicts) == 1
    assert conflicts[0].code == "BOOKING_CONFLICT"
    assert successes[0].status == BookingStatus.PENDING
    assert successes[0].is_exclusive is True


async def test_main_hall_info_only_rejects_booking(
    db_session: AsyncSession,
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    main_hall = (
        await db_session.execute(select(Space).where(Space.code == "main-hall"))
    ).scalar_one()
    assert main_hall.booking_mode == BookingMode.INFO_ONLY
    assert main_hall.is_active is True
    assert main_hall.pool_units is None
    assert main_hall.unit_seats is None

    # Availability endpoint shows main-hall in list with bookable=False and no slots
    avail_resp = await client.get(
        "/api/v1/spaces/availability",
        params={"date": "2026-12-18", "guests": 6},
    )
    assert avail_resp.status_code == 200
    mh_avail = next(s for s in avail_resp.json() if s["code"] == "main-hall")
    assert mh_avail["bookable"] is False
    assert mh_avail["available"] is False
    assert mh_avail["slots"] == []

    # Client and staff/admin bookings on main-hall are rejected with 409 SPACE_NOT_BOOKABLE
    client_user = User(
        phone="+998901110000",
        phone_verified=True,
        full_name="Ali",
        language="uz",
        role=UserRole.CLIENT,
    )
    manager_user = User(
        phone="+998901110001",
        phone_verified=True,
        full_name="Menejer",
        language="uz",
        role=UserRole.MANAGER,
    )
    db_session.add_all([client_user, manager_user])
    await db_session.flush()
    client_tok = create_access_token(
        user_id=client_user.id, role=UserRole.CLIENT, settings=test_settings
    )
    mgr_tok = create_access_token(
        user_id=manager_user.id, role=UserRole.MANAGER, settings=test_settings
    )

    client_res = await client.post(
        "/api/v1/bookings",
        headers={"Authorization": f"Bearer {client_tok}"},
        json={
            "space_id": main_hall.id,
            "start_at": "2026-12-18T18:00:00+05:00",
            "guests_count": 6,
            "purpose": "regular",
        },
    )
    assert client_res.status_code == 409
    assert client_res.json()["code"] == "SPACE_NOT_BOOKABLE"

    staff_phone_res = await client.post(
        "/api/v1/staff/bookings/phone",
        headers={"Authorization": f"Bearer {mgr_tok}"},
        json={
            "space_id": main_hall.id,
            "guest_name": "Ali",
            "guest_phone": "+998901110000",
            "start_at": "2026-12-18T18:00:00+05:00",
            "guests_count": 6,
            "purpose": "regular",
        },
    )
    assert staff_phone_res.status_code == 409
    assert staff_phone_res.json()["code"] == "SPACE_NOT_BOOKABLE"

    walkin_res = await client.post(
        "/api/v1/staff/bookings/walk-in",
        headers={"Authorization": f"Bearer {mgr_tok}"},
        json={"space_id": main_hall.id, "guests_count": 4},
    )
    assert walkin_res.status_code == 409
    assert walkin_res.json()["code"] == "SPACE_NOT_BOOKABLE"


async def test_pool_mode_uses_mixed_space_units_when_configured(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        await seed_database(session)
        main_hall = (
            await session.execute(select(Space).where(Space.code == "main-hall"))
        ).scalar_one()
        main_hall.booking_mode = BookingMode.POOL
        session.add_all(
            [
                SpaceUnit(space_id=main_hall.id, label="Stol 1", seats=4, is_active=True),
                SpaceUnit(space_id=main_hall.id, label="Stol 2", seats=6, is_active=True),
                SpaceUnit(space_id=main_hall.id, label="Stol 3", seats=8, is_active=True),
            ]
        )
        main_hall_id = main_hall.id
        await session.commit()

    start = datetime(2026, 12, 11, 18, 0, tzinfo=TASHKENT_TZ)
    end = datetime(2026, 12, 11, 20, 0, tzinfo=TASHKENT_TZ)

    async def book_pool(guests: int, name: str) -> Booking:
        async with session_factory() as s:
            service = BookingService(s)
            booking = await service.create_booking(
                space_id=main_hall_id,
                guest_name=name,
                guest_phone="+998901110000",
                start_at=start,
                end_at=end,
                guests_count=guests,
                source=BookingSource.TMA,
            )
            await s.commit()
            return booking

    # 6 guests -> fits in 1 single table (6-seat or 8-seat) -> units_needed=1
    b1 = await book_pool(6, "Oila 1")
    assert b1.units_needed == 1

    # 12 guests -> requires 2 tables (8+4) -> units_needed=2, fills all 3 units
    b2 = await book_pool(12, "Guruh 2")
    assert b2.units_needed == 2

    # No tables left
    with pytest.raises(ConflictException) as exc_info:
        await book_pool(4, "Kechikkan")
    assert exc_info.value.code == "POOL_CAPACITY_EXCEEDED"


async def test_buffer_minutes_blocks_adjacent_booking_without_gap(
    db_session: AsyncSession,
) -> None:
    await seed_database(db_session)
    venue = (
        await db_session.execute(select(VenueSettings).where(VenueSettings.id == 1))
    ).scalar_one()
    venue.buffer_minutes = 30
    room_2 = (await db_session.execute(select(Space).where(Space.code == "room-2"))).scalar_one()
    await db_session.commit()

    service = BookingService(db_session)
    first = await service.create_booking(
        space_id=room_2.id,
        guest_name="Birinchi",
        guest_phone="+998901234567",
        start_at=datetime(2026, 12, 12, 12, 0, tzinfo=TASHKENT_TZ),
        end_at=datetime(2026, 12, 12, 14, 0, tzinfo=TASHKENT_TZ),
        guests_count=10,
    )
    await db_session.commit()
    expected_end_utc = datetime(2026, 12, 12, 14, 30, tzinfo=TASHKENT_TZ).astimezone(UTC)
    assert first.during.end_utc == expected_end_utc

    # 14:15 falls inside [12:00, 14:30) buffer window
    with pytest.raises(ConflictException) as exc_info:
        await service.create_booking(
            space_id=room_2.id,
            guest_name="Ikkinchi",
            guest_phone="+998901234568",
            start_at=datetime(2026, 12, 12, 14, 15, tzinfo=TASHKENT_TZ),
            end_at=datetime(2026, 12, 12, 16, 0, tzinfo=TASHKENT_TZ),
            guests_count=10,
        )
    assert exc_info.value.code == "BOOKING_CONFLICT"

    # 14:30 starts right after half-open [12:00, 14:30)
    third = await service.create_booking(
        space_id=room_2.id,
        guest_name="Uchinchi",
        guest_phone="+998901234569",
        start_at=datetime(2026, 12, 12, 14, 30, tzinfo=TASHKENT_TZ),
        end_at=datetime(2026, 12, 12, 16, 0, tzinfo=TASHKENT_TZ),
        guests_count=10,
    )
    assert third.id != first.id


async def test_space_blocks_working_hours_exceptions_walkin_and_event_requests(
    db_session: AsyncSession,
) -> None:
    await seed_database(db_session)
    room_3 = (await db_session.execute(select(Space).where(Space.code == "room-3"))).scalar_one()
    banquet = (
        await db_session.execute(select(Space).where(Space.code == "banquet-hall"))
    ).scalar_one()
    staff = User(
        full_name="Hostess",
        phone="+998909998877",
        role=UserRole.MANAGER,
    )
    db_session.add(staff)
    await db_session.flush()

    # Technical block on Dec 15, 13:00-15:00 Tashkent
    block = SpaceBlock(
        space_id=room_3.id,
        during=TimeRange(
            start=datetime(2026, 12, 15, 13, 0, tzinfo=TASHKENT_TZ).astimezone(UTC),
            end=datetime(2026, 12, 15, 15, 0, tzinfo=TASHKENT_TZ).astimezone(UTC),
        ),
        reason="Konditsioner profilaktikasi",
        created_by_staff_id=staff.id,
    )
    db_session.add(block)

    # Closed holiday on Dec 20
    holiday = WorkingHoursException(
        date=date(2026, 12, 20),
        is_closed=True,
        reason_uz="Sanitariya kuni",
    )
    db_session.add(holiday)
    await db_session.commit()

    service = BookingService(db_session)

    # SpaceBlock conflict returns 409 SPACE_BLOCKED
    with pytest.raises(ConflictException) as blocked_exc:
        await service.create_booking(
            space_id=room_3.id,
            guest_name="Mehmon",
            guest_phone="+998901112233",
            start_at=datetime(2026, 12, 15, 14, 0, tzinfo=TASHKENT_TZ),
            end_at=datetime(2026, 12, 15, 16, 0, tzinfo=TASHKENT_TZ),
            guests_count=8,
        )
    assert blocked_exc.value.code == "SPACE_BLOCKED"

    # Closed date returns 409 VENUE_CLOSED
    with pytest.raises(ConflictException) as closed_exc:
        await service.create_booking(
            space_id=room_3.id,
            guest_name="Mehmon",
            guest_phone="+998901112233",
            start_at=datetime(2026, 12, 20, 12, 0, tzinfo=TASHKENT_TZ),
            end_at=datetime(2026, 12, 20, 14, 0, tzinfo=TASHKENT_TZ),
            guests_count=8,
        )
    assert closed_exc.value.code == "VENUE_CLOSED"

    # Banquet hall rejects direct booking -> requires event_request
    with pytest.raises(BadRequestException) as banquet_exc:
        await service.create_booking(
            space_id=banquet.id,
            guest_name="To'y egasi",
            guest_phone="+998901112233",
            start_at=datetime(2026, 12, 16, 18, 0, tzinfo=TASHKENT_TZ),
            end_at=datetime(2026, 12, 16, 22, 0, tzinfo=TASHKENT_TZ),
            guests_count=50,
        )
    assert banquet_exc.value.code == "EVENT_REQUEST_REQUIRED"

    event_req = await service.create_event_request(
        space_id=banquet.id,
        event_type="Sunnat to'y",
        event_date=date(2026, 12, 25),
        guests_count=55,
        name="Sardor",
        phone="+998901112233",
    )
    assert event_req.status == EventRequestStatus.NEW

    # Walk-in creates immediately SEATED booking (using mid-day window)
    walk_in = await service.create_booking(
        space_id=room_3.id,
        guest_name="Walk-in mehmon",
        guest_phone="-",
        start_at=datetime(2026, 12, 16, 12, 0, tzinfo=TASHKENT_TZ),
        end_at=datetime(2026, 12, 16, 12, 0, tzinfo=TASHKENT_TZ) + timedelta(hours=2),
        guests_count=10,
        source=BookingSource.WALK_IN,
        created_by_staff_id=staff.id,
    )
    assert walk_in.status == BookingStatus.SEATED
    assert walk_in.source == BookingSource.WALK_IN
    assert walk_in.purpose == BookingPurpose.REGULAR


def test_postgres_exclusion_constraint_ddl_generated() -> None:
    ddl = str(CreateTable(Booking.__table__).compile(dialect=postgresql.dialect()))
    assert "EXCLUDE USING gist" in ddl
    assert "space_id WITH =" in ddl
    assert "during WITH &&" in ddl
    assert "is_exclusive AND status IN ('pending', 'confirmed', 'seated')" in ddl
