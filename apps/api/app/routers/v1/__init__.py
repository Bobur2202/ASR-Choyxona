from fastapi import APIRouter

from app.routers.v1.admin import router as admin_router
from app.routers.v1.auth import router as auth_router
from app.routers.v1.bookings import router as bookings_router
from app.routers.v1.bot_webhook import router as bot_webhook_router
from app.routers.v1.catalog import router as catalog_router
from app.routers.v1.health import router as health_router
from app.routers.v1.orders import router as orders_router
from app.routers.v1.stream import router as stream_router
from app.routers.v1.venue import router as venue_router

api_v1_router = APIRouter()
api_v1_router.include_router(health_router)
api_v1_router.include_router(venue_router)
api_v1_router.include_router(catalog_router)
api_v1_router.include_router(auth_router)
api_v1_router.include_router(bookings_router)
api_v1_router.include_router(orders_router)
api_v1_router.include_router(stream_router)
api_v1_router.include_router(admin_router)
api_v1_router.include_router(bot_webhook_router)
