from app.core.config import Settings
from app.main import create_app
from httpx import ASGITransport, AsyncClient


async def test_rate_limit_exceeded_returns_unified_429() -> None:
    settings = Settings(
        app_env="test",
        log_level="WARNING",
        rate_limit_storage_uri="memory://",
        rate_limit_default="2/minute",
        rate_limit_enabled=True,
    )
    app = create_app(custom_settings=settings)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        first = await ac.get("/api/v1/health/live")
        second = await ac.get("/api/v1/health/live")
        third = await ac.get("/api/v1/health/live")

    assert first.status_code == 200
    assert second.status_code == 200
    assert third.status_code == 429
    data = third.json()
    assert data["code"] == "RATE_LIMIT_EXCEEDED"
    assert "X-Request-ID" in third.headers
