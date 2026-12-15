from fastapi import APIRouter, Header, Request

from app.bot.dispatcher import build_bot, build_dispatcher
from app.core.database import async_session_factory
from app.core.exceptions import UnauthorizedException
from app.core.logging import get_logger
from app.core.sse import SseEventBus
from app.dependencies.auth import get_app_settings
from app.schemas.common import ErrorResponse

logger = get_logger(__name__)
router = APIRouter(prefix="/bot", tags=["Telegram Bot Webhook"])


@router.post(
    "/webhook",
    responses={401: {"model": ErrorResponse}},
    summary="Telegram Bot Aiogram 3 webhook qabul qiluvchisi",
)
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
) -> dict[str, bool]:
    settings = get_app_settings(request)
    if (
        settings.telegram_webhook_secret
        and x_telegram_bot_api_secret_token != settings.telegram_webhook_secret
    ):
        raise UnauthorizedException(
            code="INVALID_WEBHOOK_SECRET",
            message="Webhook secret token noto'g'ri.",
        )

    bot = getattr(request.app.state, "bot", None)
    if bot is None:
        bot = build_bot(settings)
        if bot is None:
            logger.info("telegram_webhook_ignored_no_bot_token")
            return {"ok": True}
        request.app.state.bot = bot

    dp = getattr(request.app.state, "bot_dispatcher", None)
    if dp is None:
        sse_bus = getattr(request.app.state, "sse_bus", None)
        if not isinstance(sse_bus, SseEventBus):
            sse_bus = None
        dp = build_dispatcher(
            session_factory=async_session_factory,
            redis=request.app.state.redis,
            settings=settings,
            sse_bus=sse_bus,
        )
        request.app.state.bot_dispatcher = dp

    raw_update = await request.json()
    await dp.feed_raw_update(bot=bot, update=raw_update)
    return {"ok": True}
