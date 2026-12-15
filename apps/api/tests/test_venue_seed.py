from decimal import Decimal

from app.models.enums import BookingMode
from app.models.menu import Category, MenuItem, MenuItemVariant
from app.models.space import Space, SpaceUnit
from app.models.venue import ParkingArea, VenueSettings
from httpx import AsyncClient
from seeds.seed import format_seed_report, seed_database
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession


async def test_seed_is_idempotent_with_expected_counts_and_nulls(
    db_session: AsyncSession,
    client: AsyncClient,
) -> None:
    report_1 = await seed_database(db_session)
    await db_session.commit()

    # Verify expected ASR Seed counts on first run
    assert report_1.parking_count == 3
    assert report_1.spaces_total == 28
    assert report_1.spaces_active == 24
    assert len(report_1.spaces_details_pending) == 4
    assert report_1.categories_count == 12
    assert report_1.menu_items_count == 84
    assert report_1.menu_items_with_variants == 13

    report_text = format_seed_report(report_1)
    assert "28 ta" in report_text
    assert "24 ta" in report_text
    assert "84 ta" in report_text
    assert "Zakaz assorti" in report_text

    # Simulate manual admin toggles before re-seeding (including floor)
    room_1 = (
        await db_session.execute(select(Space).where(Space.code == "room-1"))
    ).scalar_one()
    room_1.is_active = False
    room_1.floor = 2

    mastava = (
        await db_session.execute(select(MenuItem).where(MenuItem.name_uz == "Mastava"))
    ).scalar_one()
    mastava.in_stock = False
    await db_session.commit()

    # Second run must be idempotent and NOT overwrite manual is_active/in_stock
    report_2 = await seed_database(db_session)
    await db_session.commit()

    assert report_2.spaces_total == 28
    assert report_2.spaces_active == 23  # room-1 stayed inactive
    assert report_2.categories_count == 12
    assert report_2.menu_items_count == 84
    assert report_2.menu_items_with_variants == 13

    # Verify DB row counts have zero duplicates
    assert (await db_session.execute(select(func.count(VenueSettings.id)))).scalar_one() == 1
    assert (await db_session.execute(select(func.count(ParkingArea.id)))).scalar_one() == 3
    assert (await db_session.execute(select(func.count(Space.id)))).scalar_one() == 28
    assert (await db_session.execute(select(func.count(Category.id)))).scalar_one() == 12
    assert (await db_session.execute(select(func.count(MenuItem.id)))).scalar_one() == 84
    assert (await db_session.execute(select(func.count(MenuItemVariant.id)))).scalar_one() == 32

    # Manual flags preserved (including floor)
    await db_session.refresh(room_1)
    await db_session.refresh(mastava)
    assert room_1.is_active is False
    assert room_1.floor == 2
    assert mastava.in_stock is False

    # Verify main-hall info_only rules & empty space_units & sori-hall inactive
    main_hall = (
        await db_session.execute(select(Space).where(Space.code == "main-hall"))
    ).scalar_one()
    assert main_hall.booking_mode == BookingMode.INFO_ONLY
    assert main_hall.is_active is True
    assert main_hall.pool_units is None
    assert main_hall.unit_seats is None

    sori_hall = (
        await db_session.execute(select(Space).where(Space.code == "sori-hall"))
    ).scalar_one()
    assert sori_hall.is_active is False
    assert sori_hall.details_pending is True
    assert (await db_session.execute(select(func.count(SpaceUnit.id)))).scalar_one() == 0

    # Verify nulls stay None and UZS -> tiyin conversion (x100)
    assert room_1.tv_inch is None
    assert room_1.air_conditioning is None
    assert room_1.call_button is None
    assert room_1.price_tiyin is None
    assert room_1.min_order_tiyin is None

    banquet = (
        await db_session.execute(select(Space).where(Space.code == "banquet-hall"))
    ).scalar_one()
    assert banquet.name_ru is None
    assert banquet.price_tiyin is None

    assert mastava.price_tiyin is None
    assert mastava.needs_review is True
    assert mastava.needs_review_note is not None

    shorva = (
        await db_session.execute(select(MenuItem).where(MenuItem.name_uz == "Qaynatma sho'rva"))
    ).scalar_one()
    assert shorva.price_tiyin == 3_600_000  # 36 000 UZS * 100

    # Verify API endpoints reflect seeded data
    venue_resp = await client.get("/api/v1/venue")
    assert venue_resp.status_code == 200
    venue_data = venue_resp.json()
    assert venue_data["name"] == "ASR Choyxonasi"
    assert venue_data["work_start"] == "07:00"
    assert venue_data["work_end"] == "23:00"
    assert venue_data["deposit_required"] is False
    assert venue_data["deposit_percent"] == 0
    assert venue_data["cancellation_policy"] is None
    assert venue_data["buffer_minutes"] is None
    assert venue_data["default_booking_duration_minutes"] == 120
    assert venue_data["pending_reminder_minutes"] == 10
    assert Decimal(str(venue_data["lat"])) == Decimal("40.506039")

    parking_resp = await client.get("/api/v1/venue/parking")
    assert parking_resp.status_code == 200
    parking_data = parking_resp.json()
    assert len(parking_data) == 3
    paid_lot = next(p for p in parking_data if p["type"] == "paid")
    assert paid_lot["price_per_hour_tiyin"] == 500_000
