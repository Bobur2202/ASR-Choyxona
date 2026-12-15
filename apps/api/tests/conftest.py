import time
from collections.abc import AsyncIterator

import app.models  # noqa: F401
import pytest
from app.core.config import Settings
from app.core.database import Base, get_db
from app.main import create_app
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import StaticPool


class FakeRedis:
    """In-memory async Redis stub supporting TTL, counters, and health checks."""

    def __init__(self, healthy: bool = True) -> None:
        self.healthy = healthy
        self._store: dict[str, tuple[str, float | None]] = {}

    def _purge_if_expired(self, key: str) -> None:
        item = self._store.get(key)
        if item is not None:
            _, expires_at = item
            if expires_at is not None and time.monotonic() >= expires_at:
                self._store.pop(key, None)

    async def ping(self) -> bool:
        if not self.healthy:
            raise ConnectionError("Redis unavailable")
        return True

    async def get(self, key: str) -> str | None:
        self._purge_if_expired(key)
        item = self._store.get(key)
        return item[0] if item is not None else None

    async def set(self, key: str, value: str, ex: int | None = None) -> bool:
        expires_at = (time.monotonic() + ex) if ex is not None else None
        self._store[key] = (str(value), expires_at)
        return True

    async def delete(self, *keys: str) -> int:
        removed = 0
        for key in keys:
            if key in self._store:
                del self._store[key]
                removed += 1
        return removed

    async def incr(self, key: str) -> int:
        self._purge_if_expired(key)
        item = self._store.get(key)
        current = int(item[0]) if item is not None else 0
        new_val = current + 1
        expires_at = item[1] if item is not None else None
        self._store[key] = (str(new_val), expires_at)
        return new_val

    async def expire(self, key: str, seconds: int) -> bool:
        self._purge_if_expired(key)
        item = self._store.get(key)
        if item is None:
            return False
        self._store[key] = (item[0], time.monotonic() + seconds)
        return True

    async def ttl(self, key: str) -> int:
        self._purge_if_expired(key)
        item = self._store.get(key)
        if item is None:
            return -2
        if item[1] is None:
            return -1
        return max(1, int(item[1] - time.monotonic()))

    async def aclose(self) -> None:
        return None


@pytest.fixture
async def db_engine() -> AsyncIterator[AsyncEngine]:
    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    yield engine
    await engine.dispose()


@pytest.fixture
def session_factory(db_engine: AsyncEngine) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(
        bind=db_engine,
        class_=AsyncSession,
        expire_on_commit=False,
        autoflush=False,
    )


@pytest.fixture
async def db_session(
    session_factory: async_sessionmaker[AsyncSession],
) -> AsyncIterator[AsyncSession]:
    async with session_factory() as session:
        yield session


@pytest.fixture
def test_settings() -> Settings:
    return Settings(
        app_env="test",
        app_debug=False,
        log_level="WARNING",
        rate_limit_storage_uri="memory://",
        rate_limit_default="100/minute",
        rate_limit_enabled=True,
        cors_origins=["http://localhost:3000"],
        telegram_bot_token="123456:TEST_BOT_TOKEN",
        telegram_bot_username="asr_test_bot",
        telegram_owner_id=999000111,
    )


@pytest.fixture
def fake_redis() -> FakeRedis:
    return FakeRedis(healthy=True)


@pytest.fixture
def app(
    db_session: AsyncSession,
    test_settings: Settings,
    fake_redis: FakeRedis,
) -> FastAPI:
    application = create_app(custom_settings=test_settings)
    application.state.redis = fake_redis

    async def override_get_db() -> AsyncIterator[AsyncSession]:
        yield db_session

    application.dependency_overrides[get_db] = override_get_db
    return application


@pytest.fixture
async def client(app: FastAPI) -> AsyncIterator[AsyncClient]:
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        yield ac
