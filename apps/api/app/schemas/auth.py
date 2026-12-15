from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.enums import UserRole


class UserRead(BaseModel):
    """Authenticated user profile schema."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    telegram_id: int | None
    phone: str | None
    phone_verified: bool
    full_name: str
    language: str
    role: UserRole
    is_active: bool
    created_at: datetime


class TokenResponse(BaseModel):
    """JWT access token + authenticated user payload (refresh token sent via httpOnly cookie)."""

    access_token: str
    token_type: str = "bearer"
    expires_in: int
    user: UserRead


class TmaAuthRequest(BaseModel):
    """Telegram Mini-App authentication payload."""

    init_data: str = Field(min_length=1)
    phone: str | None = None


class OtpRequestPayload(BaseModel):
    """Web phone OTP request payload."""

    phone: str = Field(min_length=9, max_length=24)
    channel: Literal["telegram", "sms"] = "telegram"


class OtpRequestResponse(BaseModel):
    """OTP request response containing Telegram deep-link (if applicable) and TTL."""

    channel: Literal["telegram", "sms"]
    expires_in_seconds: int
    deep_link: str | None = None
    message: str


class OtpVerifyRequest(BaseModel):
    """OTP code verification payload."""

    phone: str = Field(min_length=9, max_length=24)
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    full_name: str | None = Field(default=None, max_length=160)


class PhoneLinkRequest(BaseModel):
    """Link/verify phone for an authenticated TMA user via OTP."""

    phone: str = Field(min_length=9, max_length=24)
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")


class UserRoleUpdateRequest(BaseModel):
    """Owner-only role assignment payload."""

    role: UserRole


class AuditLogRead(BaseModel):
    """Immutable audit log record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    actor_user_id: int | None
    action: str
    entity_type: str
    entity_id: str
    changes: dict[str, Any] | None
    ip_address: str | None
    created_at: datetime
