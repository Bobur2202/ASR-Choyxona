"""Run the Aiogram 3 Telegram bot in long-polling mode for local development."""

import asyncio

try:
    import truststore

    truststore.inject_into_ssl()
except ImportError:
    pass

from app.bot.dispatcher import build_bot, build_dispatcher
from app.core.config import get_settings
from app.core.database import async_session_factory
from app.core.logging import configure_logging, get_logger
from app.core.redis import create_redis_client
from app.core.sse import SseEventBus

logger = get_logger(__name__)


async def main() -> None:
    settings = get_settings()
    configure_logging(log_level=settings.log_level, json_logs=settings.is_production)
    bot = build_bot(settings)
    if bot is None:
        raise RuntimeError("TELEGRAM_BOT_TOKEN .env faylida sozlanmagan.")

    redis_client = create_redis_client(settings.redis_url)
    sse_bus = SseEventBus()
    sse_bus.attach_redis(redis_client)
    dp = build_dispatcher(
        session_factory=async_session_factory,
        redis=redis_client,
        settings=settings,
        sse_bus=sse_bus,
    )

    me = await bot.get_me()
    logger.info("telegram_bot_polling_started", username=me.username, bot_id=me.id)
    try:
        await bot.delete_webhook(drop_pending_updates=False)
        await dp.start_polling(bot)
    finally:
        await bot.session.close()
        await redis_client.aclose()


if __name__ == "__main__":
    asyncio.run(main())
