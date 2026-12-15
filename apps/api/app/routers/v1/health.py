from fastapi import APIRouter, Depends, Request, status
from fastapi.responses import JSONResponse
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.schemas.common import HealthResponse, LivenessResponse
from app.services.health_service import HealthService

router = APIRouter(prefix="/health", tags=["Health"])


def get_redis_from_app(request: Request) -> Redis | None:
    return getattr(request.app.state, "redis", None)


@router.get(
    "/live",
    response_model=LivenessResponse,
    summary="Liveness tekshiruvi",
)
async def liveness_probe(
    settings: Settings = Depends(get_settings),
) -> LivenessResponse:
    service = HealthService(settings=settings)
    return service.get_liveness()


@router.get(
    "",
    response_model=HealthResponse,
    responses={
        status.HTTP_503_SERVICE_UNAVAILABLE: {
            "model": HealthResponse,
            "description": "Bir yoki bir nechta bog'liq servislar ishlamayapti",
        }
    },
    summary="Readiness va bog'liq servislar holati",
)
async def readiness_probe(
    db: AsyncSession = Depends(get_db),
    redis_client: Redis | None = Depends(get_redis_from_app),
    settings: Settings = Depends(get_settings),
) -> JSONResponse:
    service = HealthService(
        settings=settings,
        db_session=db,
        redis_client=redis_client,
    )
    report = await service.get_readiness()
    http_status = (
        status.HTTP_200_OK
        if report.status == "ok"
        else status.HTTP_503_SERVICE_UNAVAILABLE
    )
    return JSONResponse(status_code=http_status, content=report.model_dump(mode="json"))
