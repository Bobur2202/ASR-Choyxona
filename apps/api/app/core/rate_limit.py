from collections.abc import Callable, Iterable
from typing import Any, cast

from fastapi import Request, Response
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from starlette.routing import BaseRoute, Match

from app.core.config import Settings, get_settings


def create_limiter(custom_settings: Settings | None = None) -> Limiter:
    """Create SlowAPI limiter backed by configured Redis with in-memory fallback."""
    settings = custom_settings or get_settings()
    return Limiter(
        key_func=get_remote_address,
        default_limits=[settings.rate_limit_default],
        storage_uri=settings.rate_limit_storage_uri,
        in_memory_fallback_enabled=True,
        in_memory_fallback=[settings.rate_limit_default],
        enabled=settings.rate_limit_enabled,
        headers_enabled=True,
    )


def find_route_handler(
    routes: Iterable[BaseRoute],
    scope: dict[str, Any],
) -> Callable[..., Any] | None:
    """Recursively locate the matched route endpoint across FastAPI routers."""
    for route in routes:
        match, child_scope = route.matches(scope)
        if match == Match.FULL:
            endpoint = getattr(route, "endpoint", None)
            if callable(endpoint):
                return cast(Callable[..., Any], endpoint)
            nested_routes = getattr(route, "routes", None)
            if nested_routes is not None:
                merged_scope = {**scope, **child_scope}
                nested_handler = find_route_handler(nested_routes, merged_scope)
                if nested_handler is not None:
                    return nested_handler
            original_router = getattr(route, "original_router", None)
            if original_router is not None:
                original_routes = getattr(original_router, "routes", None)
                if original_routes is not None:
                    merged_scope = {**scope, **child_scope}
                    nested_handler = find_route_handler(original_routes, merged_scope)
                    if nested_handler is not None:
                        return nested_handler
    return None


async def apply_rate_limit(request: Request) -> Response | None:
    """Evaluate SlowAPI rate limits for the current request, returning 429 response if exceeded."""
    limiter: Limiter = request.app.state.limiter
    if not limiter.enabled or not limiter._auto_check:
        return None
    if getattr(request.state, "_rate_limiting_complete", False):
        return None

    handler = find_route_handler(request.app.routes, dict(request.scope))
    if handler is not None:
        handler_name = f"{handler.__module__}.{handler.__name__}"
        if handler_name in limiter._exempt_routes or handler_name in limiter._route_limits:
            return None

    try:
        limiter._check_request_limit(request, handler, True)
    except RateLimitExceeded as exc:
        exc_handler = request.app.exception_handlers.get(RateLimitExceeded)
        if exc_handler is not None:
            response: Response = await exc_handler(request, exc)
            view_rate_limit = getattr(request.state, "view_rate_limit", None)
            if view_rate_limit is not None:
                response = limiter._inject_headers(response, view_rate_limit)
            return response
        raise
    return None


limiter = create_limiter()
