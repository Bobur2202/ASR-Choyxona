from fastapi import FastAPI
from httpx import AsyncClient

from tests.conftest import FakeRedis


async def test_liveness_probe(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health/live")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["service"] == "ASR Choyxonasi API"
    assert "timestamp_utc" in data
    assert "X-Request-ID" in response.headers


async def test_readiness_probe_healthy(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert data["timezone"] == "Asia/Tashkent"
    assert data["components"]["database"]["status"] == "up"
    assert data["components"]["redis"]["status"] == "up"


async def test_readiness_probe_degraded_when_redis_down(
    app: FastAPI,
    client: AsyncClient,
) -> None:
    app.state.redis = FakeRedis(healthy=False)
    response = await client.get("/api/v1/health")
    assert response.status_code == 503
    data = response.json()
    assert data["status"] == "degraded"
    assert data["components"]["database"]["status"] == "up"
    assert data["components"]["redis"]["status"] == "down"
