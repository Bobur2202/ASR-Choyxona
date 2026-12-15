from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.venue import ParkingArea, VenueSettings


class VenueRepository:
    """Data access layer for venue_settings and parking_areas."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_active(self) -> VenueSettings | None:
        stmt = select(VenueSettings).where(
            VenueSettings.id == 1,
            VenueSettings.is_active.is_(True),
        )
        result = await self.session.execute(stmt)
        return result.scalar_one_or_none()

    async def list_parking_areas(self) -> list[ParkingArea]:
        stmt = select(ParkingArea).order_by(ParkingArea.id.asc())
        result = await self.session.execute(stmt)
        return list(result.scalars().all())
