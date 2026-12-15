import time
from datetime import UTC, datetime
from typing import Literal

from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.database import check_db_connection
from app.core.redis import check_redis_connection
from app.schemas.common import HealthComponent, HealthResponse, LivenessResponse


class HealthService:
    """Service checking liveness and dependency readiness."""

    def __init__(
        self,
        settings: Settings,
        db_session: AsyncSession | None = None,
        redis_client: Redis | None = None,
    ) -> None:
        self.settings = settings
        self.db_session = db_session
        self.redis_client = redis_client

    def get_liveness(self) -> LivenessResponse:
        return LivenessResponse(
            status="ok",
            service=self.settings.app_name,
            timestamp_utc=datetime.now(UTC),
        )

    async def get_readiness(self) -> HealthResponse:
        db_start = time.perf_counter()
        db_ok = (
            await check_db_connection(self.db_session)
            if self.db_session is not None
            else False
        )
        db_latency = int((time.perf_counter() - db_start) * 1000)

        redis_start = time.perf_counter()
        redis_ok = (
            await check_redis_connection(self.redis_client)
            if self.redis_client is not None
            else False
        )
        redis_latency = int((time.perf_counter() - redis_start) * 1000)

        overall_status: Literal["ok", "degraded"] = "ok" if (db_ok and redis_ok) else "degraded"

        return HealthResponse(
            status=overall_status,
            service=self.settings.app_name,
            version=self.settings.app_version,
            environment=self.settings.app_env,
            timezone=self.settings.app_timezone,
            timestamp_utc=datetime.now(UTC),
            components={
                "database": HealthComponent(
                    status="up" if db_ok else "down",
                    latency_ms=db_latency,
                ),
                "redis": HealthComponent(
                    status="up" if redis_ok else "down",
                    latency_ms=redis_latency,
                ),
            },
        )
