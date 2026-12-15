from collections.abc import Callable, Coroutine
from typing import Any

from app.core.config import Settings, get_settings
from app.core.database import get_db
from app.core.exceptions import ForbiddenException, UnauthorizedException
from app.core.security import decode_jwt_token
from app.models.enums import UserRole
from app.models.user import User
from app.repositories.user_repository import UserRepository
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.ext.asyncio import AsyncSession

_bearer_scheme = HTTPBearer(auto_error=False)


def get_app_settings(request: Request) -> Settings:
    """Resolve active application Settings from app.state when available."""
    state_settings = getattr(request.app.state, "settings", None)
    if isinstance(state_settings, Settings):
        return state_settings
    return get_settings()


async def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
    db: AsyncSession = Depends(get_db),
) -> User | None:
    """Return authenticated user if Bearer JWT is provided, otherwise None (guest mode)."""
    if credentials is None:
        return None
    settings = get_app_settings(request)
    payload = decode_jwt_token(
        credentials.credentials,
        expected_type="access",
        settings=settings,
    )
    user_id = int(payload["sub"])
    user = await UserRepository(db).get_by_id(user_id)
    if user is None or not user.is_active:
        raise UnauthorizedException(
            code="USER_NOT_FOUND",
            message="Foydalanuvchi topilmadi yoki faol emas.",
        )
    return user


async def get_current_user(
    user: User | None = Depends(get_optional_user),
) -> User:
    """Require an authenticated active user."""
    if user is None:
        raise UnauthorizedException(
            code="AUTHENTICATION_REQUIRED",
            message="Tizimga kirish talab qilinadi.",
        )
    return user


async def require_verified_phone(
    user: User = Depends(get_current_user),
) -> User:
    """Require authenticated user to have a verified +998 phone before booking."""
    if not user.phone or not user.phone_verified:
        raise ForbiddenException(
            code="PHONE_VERIFICATION_REQUIRED",
            message="Bron qilish uchun telefon raqamingizni tasdiqlashingiz kerak.",
        )
    return user


def require_roles(
    *allowed_roles: UserRole,
) -> Callable[..., Coroutine[Any, Any, User]]:
    """Build FastAPI dependency enforcing one of the allowed RBAC roles."""

    async def _dependency(user: User = Depends(get_current_user)) -> User:
        if user.role not in allowed_roles:
            raise ForbiddenException(
                code="INSUFFICIENT_ROLE",
                message="Bu bo'limga kirish uchun huquqingiz yetarli emas.",
                details={"required_roles": [r.value for r in allowed_roles]},
            )
        return user

    return _dependency


require_staff = require_roles(
    UserRole.WAITER,
    UserRole.KITCHEN,
    UserRole.MANAGER,
    UserRole.OWNER,
)
require_admin = require_roles(UserRole.MANAGER, UserRole.OWNER)
require_owner = require_roles(UserRole.OWNER)
