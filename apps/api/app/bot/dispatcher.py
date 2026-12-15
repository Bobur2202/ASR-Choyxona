from collections.abc import Awaitable, Callable
from typing import Any

from aiogram import BaseMiddleware, Bot, Dispatcher
from aiogram.client.default import DefaultBotProperties
from aiogram.enums import ParseMode
from aiogram.types import TelegramObject
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.bot.auth_handlers import bot_auth_router
from app.bot.booking_handlers import bot_booking_router
from app.bot.staff_handlers import bot_staff_router
from app.core.config import Settings
from app.core.sse import SseEventBus


class DbSessionMiddleware(BaseMiddleware):
    """Provide per-update AsyncSession + shared runtime dependencies to Aiogram handlers."""

    def __init__(
        self,
        *,
        session_factory: async_sessionmaker[AsyncSession],
        redis: Any,
        settings: Settings,
        sse_bus: SseEventBus | None,
    ) -> None:
        self.session_factory = session_factory
        self.redis = redis
        self.settings = settings
        self.sse_bus = sse_bus

    async def __call__(
        self,
        handler: Callable[[TelegramObject, dict[str, Any]], Awaitable[Any]],
        event: TelegramObject,
        data: dict[str, Any],
    ) -> Any:
        data.setdefault("redis", self.redis)
        data.setdefault("settings", self.settings)
        data.setdefault("sse_bus", self.sse_bus)
        async with self.session_factory() as session:
            data["session"] = session
            return await handler(event, data)


def build_bot(settings: Settings) -> Bot | None:
    """Instantiate Aiogram Bot when TELEGRAM_BOT_TOKEN is configured."""
    if not settings.telegram_bot_token:
        return None
    return Bot(
        token=settings.telegram_bot_token,
        default=DefaultBotProperties(parse_mode=ParseMode.HTML),
    )


def build_dispatcher(
    *,
    session_factory: async_sessionmaker[AsyncSession],
    redis: Any,
    settings: Settings,
    sse_bus: SseEventBus | None,
) -> Dispatcher:
    """Create configured Aiogram 3 Dispatcher with all customer and staff routers."""
    dp = Dispatcher()
    dp.update.outer_middleware(
        DbSessionMiddleware(
            session_factory=session_factory,
            redis=redis,
            settings=settings,
            sse_bus=sse_bus,
        )
    )
    dp.include_router(bot_auth_router)
    dp.include_router(bot_booking_router)
    dp.include_router(bot_staff_router)
    return dp
