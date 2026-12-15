from app.core.config import Settings
from app.main import create_app
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient


async def test_not_found_returns_unified_error_shape(client: AsyncClient) -> None:
    response = await client.get("/api/v1/venue", headers={"X-Request-ID": "req-test-123"})
    assert response.status_code == 404
    assert response.headers["X-Request-ID"] == "req-test-123"
    data = response.json()
    assert data["code"] == "VENUE_NOT_CONFIGURED"
    assert isinstance(data["message"], str)
    assert "details" in data


async def test_cors_allows_configured_origin(client: AsyncClient) -> None:
    response = await client.options(
        "/api/v1/health/live",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:3000"


async def test_unhandled_exception_returns_unified_500(test_settings: Settings) -> None:
    app: FastAPI = create_app(custom_settings=test_settings)

    @app.get("/api/v1/boom")
    async def boom() -> None:
        raise RuntimeError("sensitive internal detail")

    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://testserver") as ac:
        response = await ac.get("/api/v1/boom")

    assert response.status_code == 500
    data = response.json()
    assert data["code"] == "INTERNAL_SERVER_ERROR"
    assert data["details"] is None
    assert "sensitive internal detail" not in response.text
