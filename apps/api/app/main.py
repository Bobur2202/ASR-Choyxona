import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager

import structlog
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from slowapi import Limiter

from app.core.config import Settings, get_settings
from app.core.exceptions import register_exception_handlers
from app.core.logging import configure_logging, get_logger
from app.core.rate_limit import apply_rate_limit, create_limiter
from app.core.redis import create_redis_client
from app.core.sse import SseEventBus
from app.routers.v1 import api_v1_router

try:
    import truststore

    truststore.inject_into_ssl()
except ImportError:
    pass

logger = get_logger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Manage application startup and graceful shutdown resources."""
    settings: Settings = getattr(app.state, "settings", get_settings())
    redis_client = create_redis_client(settings.redis_url)
    app.state.redis = redis_client
    sse_bus = getattr(app.state, "sse_bus", None)
    if isinstance(sse_bus, SseEventBus):
        sse_bus.attach_redis(redis_client)
    logger.info(
        "api_starting",
        app_env=settings.app_env,
        timezone=settings.app_timezone,
    )
    try:
        yield
    finally:
        bot = getattr(app.state, "bot", None)
        if bot is not None:
            await bot.session.close()
        await redis_client.aclose()
        logger.info("api_stopped")


def create_app(custom_settings: Settings | None = None) -> FastAPI:
    """FastAPI application factory."""
    settings = custom_settings or get_settings()
    configure_logging(
        log_level=settings.log_level,
        json_logs=settings.is_production,
    )

    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        docs_url="/docs" if not settings.is_production else None,
        redoc_url="/redoc" if not settings.is_production else None,
        openapi_url="/openapi.json" if not settings.is_production else None,
        lifespan=lifespan,
    )
    app.state.settings = settings
    app.state.limiter = create_limiter(settings)
    app.state.sse_bus = SseEventBus()

    register_exception_handlers(app)

    @app.middleware("http")
    async def request_context_and_rate_limit_middleware(
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        request.state.request_id = request_id
        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(
            request_id=request_id,
            method=request.method,
            path=request.url.path,
        )
        start = time.perf_counter()

        rate_limit_response = await apply_rate_limit(request)
        if rate_limit_response is not None:
            rate_limit_response.headers["X-Request-ID"] = request_id
            return rate_limit_response

        response = await call_next(request)
        active_limiter: Limiter = request.app.state.limiter
        view_rate_limit = getattr(request.state, "view_rate_limit", None)
        if active_limiter.enabled and view_rate_limit is not None:
            response = active_limiter._inject_headers(response, view_rate_limit)

        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers["X-Request-ID"] = request_id
        logger.info(
            "http_request",
            status_code=response.status_code,
            duration_ms=duration_ms,
        )
        return response

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["X-Request-ID", "X-RateLimit-Limit", "X-RateLimit-Remaining"],
    )

    app.include_router(api_v1_router, prefix=settings.api_v1_prefix)
    return app


app = create_app()
