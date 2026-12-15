from typing import cast

from redis.asyncio import Redis

from app.core.config import get_settings


def create_redis_client(redis_url: str | None = None) -> Redis:
    """Create an async Redis client."""
    settings = get_settings()
    client = Redis.from_url(
        redis_url or settings.redis_url,
        encoding="utf-8",
        decode_responses=True,
        socket_connect_timeout=1.5,
        socket_timeout=1.5,
    )
    return cast(Redis, client)


async def check_redis_connection(client: Redis) -> bool:
    """Verify Redis connectivity with PING."""
    try:
        return bool(await client.ping())
    except Exception:
        return False
