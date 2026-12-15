from datetime import date, datetime

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.booking import Booking, EventRequest
from app.models.enums import BookingStatus
from app.models.space import Space, SpaceBlock, SpaceUnit
from app.models.types import TimeRange
from app.models.venue import VenueSettings, WorkingHoursException

ACTIVE_BOOKING_STATUSES = (
    BookingStatus.PENDING,
    BookingStatus.CONFIRMED,
    BookingStatus.SEATED,
)


class BookingRepository:
    """Data access layer for bookings, space blocks, working hours, and event requests."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def acquire_space_lock(self, space_id: int) -> None:
        """Acquire PostgreSQL transaction-level advisory lock for a space."""
        bind = self.session.get_bind()
        if bind.dialect.name == "postgresql":
            await self.session.execute(
                text("SELECT pg_advisory_xact_lock(:space_id)"),
                {"space_id": space_id},
            )

    async def get_venue_settings(self) -> VenueSettings | None:
        result = await self.session.execute(select(VenueSettings).where(VenueSettings.id == 1))
        return result.scalar_one_or_none()

    async def get_space_by_id(self, space_id: int) -> Space | None:
        result = await self.session.execute(select(Space).where(Space.id == space_id))
        return result.scalar_one_or_none()

    async def get_working_hours_exception(
        self, target_date: date
    ) -> WorkingHoursException | None:
        result = await self.session.execute(
            select(WorkingHoursException).where(WorkingHoursException.date == target_date)
        )
        return result.scalar_one_or_none()

    async def list_overlapping_blocks(
        self,
        space_id: int,
        during: TimeRange,
    ) -> list[SpaceBlock]:
        bind = self.session.get_bind()
        stmt = select(SpaceBlock).where(SpaceBlock.space_id == space_id)
        if bind.dialect.name == "postgresql":
            pg_range = Range(during.start_utc, during.end_utc, bounds="[)")
            stmt = stmt.where(SpaceBlock.during.op("&&")(pg_range))
            result = await self.session.execute(stmt)
            return list(result.scalars().all())

        result = await self.session.execute(stmt)
        return [block for block in result.scalars().all() if block.during.overlaps(during)]

    async def list_overlapping_active_bookings(
        self,
        space_id: int,
        during: TimeRange,
        *,
        exclude_booking_id: int | None = None,
    ) -> list[Booking]:
        bind = self.session.get_bind()
        stmt = select(Booking).where(
            Booking.space_id == space_id,
            Booking.status.in_(ACTIVE_BOOKING_STATUSES),
        )
        if exclude_booking_id is not None:
            stmt = stmt.where(Booking.id != exclude_booking_id)
        if bind.dialect.name == "postgresql":
            pg_range = Range(during.start_utc, during.end_utc, bounds="[)")
            stmt = stmt.where(Booking.during.op("&&")(pg_range))
            result = await self.session.execute(stmt)
            return list(result.scalars().all())

        result = await self.session.execute(stmt)
        return [booking for booking in result.scalars().all() if booking.during.overlaps(during)]

    async def list_active_spaces(self) -> list[Space]:
        stmt = (
            select(Space)
            .where(Space.is_active.is_(True))
            .order_by(Space.sort_order.asc(), Space.id.asc())
        )
        result = await self.session.execute(stmt)
        return list(result.scalars().all())

    async def list_active_space_units(self, space_id: int) -> list[SpaceUnit]:
        result = await self.session.execute(
            select(SpaceUnit)
            .where(SpaceUnit.space_id == space_id, SpaceUnit.is_active.is_(True))
            .order_by(SpaceUnit.seats.asc(), SpaceUnit.id.asc())
        )
        return list(result.scalars().all())

    async def list_blocks_for_space(self, space_id: int) -> list[SpaceBlock]:
        result = await self.session.execute(
            select(SpaceBlock).where(SpaceBlock.space_id == space_id)
        )
        return list(result.scalars().all())

    async def list_user_bookings(self, user_id: int) -> list[Booking]:
        result = await self.session.execute(
            select(Booking)
            .where(Booking.user_id == user_id)
            .order_by(Booking.created_at.desc(), Booking.id.desc())
        )
        return list(result.scalars().all())

    async def list_bookings_by_status(self, status: BookingStatus) -> list[Booking]:
        result = await self.session.execute(
            select(Booking).where(Booking.status == status).order_by(Booking.id.asc())
        )
        return list(result.scalars().all())

    async def add_booking(self, booking: Booking) -> Booking:
        self.session.add(booking)
        await self.session.flush()
        return booking

    async def add_event_request(self, event_request: EventRequest) -> EventRequest:
        self.session.add(event_request)
        await self.session.flush()
        return event_request

    async def get_booking_by_id(self, booking_id: int) -> Booking | None:
        result = await self.session.execute(select(Booking).where(Booking.id == booking_id))
        return result.scalar_one_or_none()

    async def list_bookings_for_space(
        self,
        space_id: int,
        *,
        from_utc: datetime | None = None,
        to_utc: datetime | None = None,
    ) -> list[Booking]:
        stmt = select(Booking).where(Booking.space_id == space_id).order_by(Booking.id.asc())
        result = await self.session.execute(stmt)
        bookings = list(result.scalars().all())
        if from_utc is None and to_utc is None:
            return bookings
        filtered: list[Booking] = []
        for booking in bookings:
            if from_utc is not None and booking.during.end_utc <= from_utc:
                continue
            if to_utc is not None and booking.during.start_utc >= to_utc:
                continue
            filtered.append(booking)
        return filtered
