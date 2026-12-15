from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class ErrorResponse(BaseModel):
    """Unified API error format: {code, message, details}."""

    code: str = Field(..., description="Mashina o'qiydigan xato kodi")
    message: str = Field(..., description="Foydalanuvchiga ko'rsatiladigan xabar")
    details: dict[str, Any] | list[Any] | None = Field(
        default=None,
        description="Qo'shimcha diagnostika yoki validatsiya tafsilotlari",
    )


class HealthComponent(BaseModel):
    """Health check status for an external dependency."""

    status: Literal["up", "down"]
    latency_ms: int | None = None


class HealthResponse(BaseModel):
    """Full readiness health check response."""

    model_config = ConfigDict(from_attributes=True)

    status: Literal["ok", "degraded"]
    service: str
    version: str
    environment: str
    timezone: str
    timestamp_utc: datetime
    components: dict[str, HealthComponent]


class LivenessResponse(BaseModel):
    """Lightweight liveness probe response."""

    status: Literal["ok"]
    service: str
    timestamp_utc: datetime
