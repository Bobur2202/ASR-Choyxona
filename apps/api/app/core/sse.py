import asyncio
import json
from collections import defaultdict
from collections.abc import AsyncIterator, Iterable
from datetime import UTC, datetime
from typing import Any

from app.core.logging import get_logger

logger = get_logger(__name__)
SSE_CHANNEL_PREFIX = "sse:"


class SseEventBus:
    """Multi-worker Redis Pub/Sub SSE event bus with automatic in-memory fallback."""

    def __init__(self, redis_client: Any = None) -> None:
        self._redis = redis_client
        self._subscribers: dict[str, set[asyncio.Queue[str]]] = defaultdict(set)
        self._recent_events: dict[str, list[str]] = defaultdict(list)

    def attach_redis(self, redis_client: Any) -> None:
        """Attach an async Redis client for multi-worker Pub/Sub fanout."""
        self._redis = redis_client

    def _has_pubsub(self) -> bool:
        return (
            self._redis is not None
            and callable(getattr(self._redis, "publish", None))
            and callable(getattr(self._redis, "pubsub", None))
        )

    @staticmethod
    def format_sse_frame(event: str, data: dict[str, Any]) -> str:
        payload = {
            **data,
            "timestamp_utc": datetime.now(UTC).isoformat(),
        }
        return f"event: {event}\ndata: {json.dumps(payload, default=str)}\n\n"

    def _publish_local(self, channel: str, frame: str) -> None:
        for queue in list(self._subscribers[channel]):
            queue.put_nowait(frame)

    async def publish(
        self,
        *,
        channels: Iterable[str],
        event: str,
        data: dict[str, Any],
    ) -> None:
        frame = self.format_sse_frame(event, data)
        for channel in channels:
            history = self._recent_events[channel]
            history.append(frame)
            if len(history) > 50:
                del history[0 : len(history) - 50]

            if self._has_pubsub():
                try:
                    await self._redis.publish(f"{SSE_CHANNEL_PREFIX}{channel}", frame)
                    continue
                except Exception as exc:
                    logger.warning(
                        "sse_redis_publish_fallback",
                        channel=channel,
                        error=str(exc),
                    )
            self._publish_local(channel, frame)

    def recent_events(self, channel: str) -> list[str]:
        return list(self._recent_events.get(channel, []))

    async def subscribe(
        self,
        channel: str,
        *,
        once: bool = False,
        heartbeat_seconds: float = 15.0,
    ) -> AsyncIterator[str]:
        if once:
            yield self.format_sse_frame("connected", {"channel": channel})
            return

        if self._has_pubsub():
            pubsub = self._redis.pubsub(ignore_subscribe_messages=True)
            redis_channel = f"{SSE_CHANNEL_PREFIX}{channel}"
            try:
                await pubsub.subscribe(redis_channel)
                yield self.format_sse_frame("connected", {"channel": channel})
                while True:
                    msg = await pubsub.get_message(timeout=heartbeat_seconds)
                    if msg is not None and msg.get("data") is not None:
                        raw_data = msg["data"]
                        frame = (
                            raw_data.decode("utf-8")
                            if isinstance(raw_data, bytes)
                            else str(raw_data)
                        )
                        yield frame
                    else:
                        yield ": keepalive\n\n"
                return
            except Exception as exc:
                logger.warning(
                    "sse_redis_subscribe_fallback",
                    channel=channel,
                    error=str(exc),
                )
            finally:
                try:
                    await pubsub.unsubscribe(redis_channel)
                    await pubsub.aclose()
                except Exception:
                    pass

        queue: asyncio.Queue[str] = asyncio.Queue()
        self._subscribers[channel].add(queue)
        try:
            yield self.format_sse_frame("connected", {"channel": channel})
            while True:
                try:
                    frame = await asyncio.wait_for(queue.get(), timeout=heartbeat_seconds)
                    yield frame
                except TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            self._subscribers[channel].discard(queue)
