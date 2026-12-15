from datetime import UTC, datetime, timedelta
from typing import Any

from arq import cron
from arq.connections import RedisSettings
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.database import async_session_factory
from app.core.logging import get_logger
from app.models.enums import BookingStatus
from app.repositories.booking_repository import BookingRepository
from app.services.notification_service import NotificationService

logger = get_logger(__name__)


async def run_pending_manager_reminders(
    session: AsyncSession,
    settings: Settings,
    *,
    now_utc: datetime | None = None,
) -> int:
    """Send reminder to managers if a pending booking exceeds pending_reminder_minutes."""
    repo = BookingRepository(session)
    venue = await repo.get_venue_settings()
    if venue is None:
        return 0

    current = now_utc or datetime.now(UTC)
    threshold = timedelta(minutes=venue.pending_reminder_minutes)
    pending_bookings = await repo.list_bookings_by_status(BookingStatus.PENDING)
    notifier = NotificationService(session=session, settings=settings)

    dispatched = 0
    for booking in pending_bookings:
        created_at = booking.created_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=UTC)
        if current - created_at < threshold:
            continue
        if await notifier.has_notification_for_booking(
            template_key="pending_manager_reminder",
            booking_id=booking.id,
        ):
            continue
        rows = await notifier.notify_managers_pending_booking(booking)
        if rows:
            dispatched += 1
    return dispatched


async def run_two_hour_checkin_reminders(
    session: AsyncSession,
    settings: Settings,
    *,
    now_utc: datetime | None = None,
) -> int:
    """Send 2-hour pre-arrival check-in reminder with Keldim / Bekor qilish buttons."""
    repo = BookingRepository(session)
    current = now_utc or datetime.now(UTC)
    window_start = current + timedelta(minutes=115)
    window_end = current + timedelta(minutes=125)

    confirmed = await repo.list_bookings_by_status(BookingStatus.CONFIRMED)
    notifier = NotificationService(session=session, settings=settings)

    sent_count = 0
    for booking in confirmed:
        if not (window_start <= booking.during.start_utc <= window_end):
            continue
        if await notifier.has_notification_for_booking(
            template_key="booking_2h_reminder",
            booking_id=booking.id,
        ):
            continue
        await notifier.send_two_hour_checkin_reminder(booking)
        sent_count += 1
    return sent_count


async def check_pending_booking_reminders(ctx: dict[str, Any]) -> int:
    """ARQ cron job checking overdue pending bookings."""
    settings = get_settings()
    async with async_session_factory() as session:
        count = await run_pending_manager_reminders(session, settings)
        await session.commit()
    logger.info("arq_pending_reminders_done", count=count)
    return count


async def send_upcoming_booking_reminders(ctx: dict[str, Any]) -> int:
    """ARQ cron job dispatching 2-hour check-in reminders."""
    settings = get_settings()
    async with async_session_factory() as session:
        count = await run_two_hour_checkin_reminders(session, settings)
        await session.commit()
    logger.info("arq_2h_reminders_done", count=count)
    return count


async def run_post_visit_review_requests(
    session: AsyncSession,
    settings: Settings,
    *,
    now_utc: datetime | None = None,
) -> int:
    """Send 1-5 star review request 2 hours after guest visit ends."""
    repo = BookingRepository(session)
    current = now_utc or datetime.now(UTC)
    window_start = current - timedelta(minutes=125)
    window_end = current - timedelta(minutes=115)

    notifier = NotificationService(session=session, settings=settings)
    sent_count = 0
    for status in (BookingStatus.COMPLETED, BookingStatus.SEATED, BookingStatus.CONFIRMED):
        bookings = await repo.list_bookings_by_status(status)
        for booking in bookings:
            if not (window_start <= booking.during.end_utc <= window_end):
                continue
            if await notifier.has_notification_for_booking(
                template_key="booking_review_request",
                booking_id=booking.id,
            ):
                continue
            await notifier.send_post_visit_review_request(booking)
            sent_count += 1
    return sent_count


async def send_post_visit_reviews(ctx: dict[str, Any]) -> int:
    """ARQ cron job dispatching post-visit review prompts."""
    settings = get_settings()
    async with async_session_factory() as session:
        count = await run_post_visit_review_requests(session, settings)
        await session.commit()
    logger.info("arq_post_visit_reviews_done", count=count)
    return count


class WorkerSettings:
    """ARQ worker configuration for periodic booking reminders."""

    _minutes = {0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55}
    functions = [
        check_pending_booking_reminders,
        send_upcoming_booking_reminders,
        send_post_visit_reviews,
    ]
    cron_jobs = [
        cron(check_pending_booking_reminders, minute=_minutes),
        cron(send_upcoming_booking_reminders, minute=_minutes),
        cron(send_post_visit_reviews, minute=_minutes),
    ]
    redis_settings = RedisSettings.from_dsn(get_settings().redis_url)
