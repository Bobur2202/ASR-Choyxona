from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import normalize_uz_phone
from app.schemas.common import ErrorResponse
from app.schemas.venue import ParkingAreaRead, VenueSettingsRead
from app.services.audit_service import AuditService
from app.services.venue_service import VenueService

router = APIRouter(tags=["Venue"])


class FeedbackCreateRequest(BaseModel):
    """Public guest complaint or suggestion submission."""

    name: str = Field(min_length=1, max_length=120)
    phone: str = Field(min_length=9, max_length=32)
    category: str = Field(default="suggestion", max_length=32)
    message: str = Field(min_length=5, max_length=2000)


class FeedbackRead(BaseModel):
    """Feedback submission confirmation."""

    id: int
    status: str = "received"


@router.get(
    "/venue",
    response_model=VenueSettingsRead,
    responses={404: {"model": ErrorResponse}},
    summary="Faol choyxona sozlamalarini olish",
)
async def get_venue_settings(
    db: AsyncSession = Depends(get_db),
) -> VenueSettingsRead:
    service = VenueService(session=db)
    return await service.get_public_settings()


@router.get(
    "/venue/parking",
    response_model=list[ParkingAreaRead],
    summary="Avtoturargoh zonalarini olish",
)
async def list_parking_areas(
    db: AsyncSession = Depends(get_db),
) -> list[ParkingAreaRead]:
    service = VenueService(session=db)
    return await service.list_parking_areas()


@router.post(
    "/feedback",
    response_model=FeedbackRead,
    status_code=status.HTTP_201_CREATED,
    responses={400: {"model": ErrorResponse}},
    summary="Mehmon shikoyat yoki taklifini yuborish",
)
async def submit_feedback(
    payload: FeedbackCreateRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> FeedbackRead:
    phone = normalize_uz_phone(payload.phone)
    ip = request.client.host if request.client else None
    entry = await AuditService(db).log_action(
        actor_user_id=None,
        action="guest.feedback_submitted",
        entity_type="feedback",
        entity_id=payload.category,
        old_values=None,
        new_values={
            "name": payload.name.strip(),
            "phone": phone,
            "category": payload.category,
            "message": payload.message.strip(),
        },
        ip_address=ip,
    )
    await db.commit()
    return FeedbackRead(id=entry.id)
