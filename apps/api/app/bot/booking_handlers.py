from aiogram import F, Router
from aiogram.types import CallbackQuery, Message
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.messages import render_bot_message
from app.core.sse import SseEventBus
from app.models.engagement import Review
from app.models.enums import BookingStatus
from app.models.user import User
from app.repositories.booking_repository import BookingRepository
from app.repositories.user_repository import UserRepository

bot_booking_router = Router(name="booking_callbacks")


async def _user_lang(session: AsyncSession, tg_user_id: int | None) -> str:
    if tg_user_id is None:
        return "uz"
    user = await UserRepository(session).get_by_telegram_id(tg_user_id)
    return user.language if user is not None else "uz"


@bot_booking_router.callback_query(F.data.startswith("booking_checkin:"))
async def handle_booking_checkin(
    callback: CallbackQuery,
    session: AsyncSession,
    sse_bus: SseEventBus | None = None,
) -> None:
    """Guest tapped 'Keldim' on the 2-hour reminder message."""
    if callback.data is None:
        return
    booking_id = int(callback.data.split(":", 1)[1])
    lang = await _user_lang(session, callback.from_user.id if callback.from_user else None)
    repo = BookingRepository(session)
    booking = await repo.get_booking_by_id(booking_id)
    if booking is None:
        await callback.answer(render_bot_message("booking_not_found", lang), show_alert=True)
        return

    if booking.status == BookingStatus.CONFIRMED:
        booking.status = BookingStatus.SEATED
        await session.commit()
        if sse_bus is not None:
            await sse_bus.publish(
                channels=["waiters", "admin"],
                event="booking.checkin_confirmed",
                data={"booking_id": booking.id, "space_id": booking.space_id},
            )

    text = render_bot_message("checkin_confirmed", lang)
    if callback.message is not None and isinstance(callback.message, Message):
        await callback.message.edit_text(text)
    await callback.answer(text, show_alert=True)


@bot_booking_router.callback_query(F.data.startswith("booking_cancel:"))
async def handle_booking_cancel_callback(
    callback: CallbackQuery,
    session: AsyncSession,
    sse_bus: SseEventBus | None = None,
) -> None:
    """Guest tapped 'Bekor qilish' on the 2-hour reminder message."""
    if callback.data is None:
        return
    booking_id = int(callback.data.split(":", 1)[1])
    lang = await _user_lang(session, callback.from_user.id if callback.from_user else None)
    repo = BookingRepository(session)
    booking = await repo.get_booking_by_id(booking_id)
    if booking is None:
        await callback.answer(render_bot_message("booking_not_found", lang), show_alert=True)
        return

    if booking.status in (BookingStatus.PENDING, BookingStatus.CONFIRMED):
        booking.status = BookingStatus.CANCELLED
        await session.commit()
        if sse_bus is not None:
            await sse_bus.publish(
                channels=["waiters", "admin"],
                event="booking.cancelled_by_guest",
                data={"booking_id": booking.id, "space_id": booking.space_id},
            )

    text = render_bot_message("booking_cancelled", lang)
    if callback.message is not None and isinstance(callback.message, Message):
        await callback.message.edit_text(text)
    await callback.answer(text, show_alert=True)


@bot_booking_router.callback_query(F.data.startswith("review:"))
async def handle_post_visit_review(
    callback: CallbackQuery,
    session: AsyncSession,
) -> None:
    """Guest tapped 1-5 star inline rating 2 hours after visit."""
    if callback.data is None or callback.from_user is None:
        return
    parts = callback.data.split(":")
    if len(parts) != 3:
        return
    booking_id = int(parts[1])
    rating = max(1, min(5, int(parts[2])))

    user: User | None = await UserRepository(session).get_by_telegram_id(callback.from_user.id)
    lang = user.language if user is not None else "uz"

    booking = await BookingRepository(session).get_booking_by_id(booking_id)
    if booking is None:
        await callback.answer(render_bot_message("booking_not_found", lang), show_alert=True)
        return

    existing = (
        await session.execute(select(Review).where(Review.booking_id == booking.id))
    ).scalar_one_or_none()
    if existing is not None:
        existing.rating = rating
    else:
        session.add(
            Review(
                user_id=user.id if user is not None else booking.user_id,
                booking_id=booking.id,
                space_id=booking.space_id,
                rating=rating,
                is_published=True,
            )
        )
    await session.commit()

    thanks = render_bot_message("review_thanks", lang, rating=rating)
    if callback.message is not None and isinstance(callback.message, Message):
        await callback.message.edit_text(thanks)
    await callback.answer(thanks, show_alert=True)
