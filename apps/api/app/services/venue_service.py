from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import NotFoundException
from app.repositories.venue_repository import VenueRepository
from app.schemas.venue import ParkingAreaRead, VenueSettingsRead


class VenueService:
    """Business logic for venue settings and parking info."""

    def __init__(self, session: AsyncSession) -> None:
        self.repository = VenueRepository(session)

    async def get_public_settings(self) -> VenueSettingsRead:
        venue = await self.repository.get_active()
        if venue is None:
            raise NotFoundException(
                code="VENUE_NOT_CONFIGURED",
                message="Choyxona sozlamalari topilmadi.",
            )
        return VenueSettingsRead.model_validate(venue)

    async def list_parking_areas(self) -> list[ParkingAreaRead]:
        areas = await self.repository.list_parking_areas()
        return [ParkingAreaRead.model_validate(area) for area in areas]
