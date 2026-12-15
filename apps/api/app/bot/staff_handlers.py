from aiogram import F, Router
from aiogram.types import CallbackQuery, InlineKeyboardButton, InlineKeyboardMarkup, Message
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.sse import SseEventBus
from app.models.booking import EventRequest
from app.models.enums import EventRequestStatus, OrderStatus, UserRole
from app.models.user import User
from app.repositories.user_repository import UserRepository
from app.services.audit_service import AuditService
from app.services.booking_service import BookingService
from app.services.order_service import OrderService

bot_staff_router = Router(name="staff_callbacks")


async def _resolve_staff_actor(
    *,
    callback: CallbackQuery,
    session: AsyncSession,
    settings: Settings,
    allowed_roles: tuple[UserRole, ...],
) -> User | None:
    if callback.from_user is None:
        return None
    tg_id = int(callback.from_user.id)
    repo = UserRepository(session)
    user = await repo.get_by_telegram_id(tg_id)
    if user is None and settings.telegram_owner_id == tg_id:
        user = User(
            telegram_id=tg_id,
            full_name=callback.from_user.full_name or "Owner",
            language="uz",
            role=UserRole.OWNER,
        )
        await repo.add_user(user)
    if user is None or user.role not in allowed_roles:
        return None
    return user


def _actor_label(callback: CallbackQuery, actor: User) -> str:
    if callback.from_user and callback.from_user.username:
        return f"{actor.full_name} (@{callback.from_user.username})"
    return actor.full_name


@bot_staff_router.callback_query(F.data.startswith("staff_booking_confirm:"))
async def handle_staff_booking_confirm(
    callback: CallbackQuery,
    session: AsyncSession,
    settings: Settings,
    sse_bus: SseEventBus | None = None,
) -> None:
    """Manager/owner clicks [Tasdiqlash] in staff group."""
    if callback.data is None:
        return
    actor = await _resolve_staff_actor(
        callback=callback,
        session=session,
        settings=settings,
        allowed_roles=(UserRole.MANAGER, UserRole.OWNER),
    )
    if actor is None:
        await callback.answer("Faqat menejer yoki owner tasdiqlay oladi.", show_alert=True)
        return

    booking_id = int(callback.data.split(":", 1)[1])
    booking = await BookingService(session).confirm_booking(
        booking_id=booking_id,
        manager=actor,
        settings=settings,
    )
    await session.commit()

    if sse_bus is not None:
        await sse_bus.publish(
            channels=["waiters", "admin"],
            event="booking.status_updated",
            data={
                "booking_id": booking.id,
                "space_id": booking.space_id,
                "status": booking.status.value,
                "actor": actor.full_name,
            },
        )

    who = _actor_label(callback, actor)
    if callback.message is not None and isinstance(callback.message, Message):
        base_text = callback.message.text or f"Bron #{booking.id}"
        await callback.message.edit_text(f"{base_text}\n\nTasdiqladi: {who}")
    await callback.answer(f"Bron #{booking.id} tasdiqlandi.")


@bot_staff_router.callback_query(F.data.startswith("staff_booking_reject:"))
async def handle_staff_booking_reject(
    callback: CallbackQuery,
    session: AsyncSession,
    settings: Settings,
    sse_bus: SseEventBus | None = None,
) -> None:
    """Manager/owner clicks [Rad etish] in staff group."""
    if callback.data is None:
        return
    actor = await _resolve_staff_actor(
        callback=callback,
        session=session,
        settings=settings,
        allowed_roles=(UserRole.MANAGER, UserRole.OWNER),
    )
    if actor is None:
        await callback.answer("Faqat menejer yoki owner rad eta oladi.", show_alert=True)
        return

    booking_id = int(callback.data.split(":", 1)[1])
    booking = await BookingService(session).reject_booking(
        booking_id=booking_id,
        manager=actor,
        settings=settings,
    )
    await session.commit()

    if sse_bus is not None:
        await sse_bus.publish(
            channels=["waiters", "admin"],
            event="booking.status_updated",
            data={
                "booking_id": booking.id,
                "space_id": booking.space_id,
                "status": booking.status.value,
                "actor": actor.full_name,
            },
        )

    who = _actor_label(callback, actor)
    if callback.message is not None and isinstance(callback.message, Message):
        base_text = callback.message.text or f"Bron #{booking.id}"
        await callback.message.edit_text(f"{base_text}\n\nRad etdi: {who}")
    await callback.answer(f"Bron #{booking.id} rad etildi.")


@bot_staff_router.callback_query(F.data.startswith("staff_event_"))
async def handle_staff_event_decision(
    callback: CallbackQuery,
    session: AsyncSession,
    settings: Settings,
    sse_bus: SseEventBus | None = None,
) -> None:
    """Manager/owner clicks [Tasdiqlash] or [Rad etish] on an event request."""
    if callback.data is None:
        return
    actor = await _resolve_staff_actor(
        callback=callback,
        session=session,
        settings=settings,
        allowed_roles=(UserRole.MANAGER, UserRole.OWNER),
    )
    if actor is None:
        await callback.answer("Faqat menejer yoki owner boshqara oladi.", show_alert=True)
        return

    action_part, event_id_str = callback.data.split(":", 1)
    event_id = int(event_id_str)
    req = (
        await session.execute(select(EventRequest).where(EventRequest.id == event_id))
    ).scalar_one_or_none()
    if req is None:
        await callback.answer("Tadbir so'rovi topilmadi.", show_alert=True)
        return

    old_status = req.status.value
    is_confirm = action_part == "staff_event_confirm"
    req.status = EventRequestStatus.CONFIRMED if is_confirm else EventRequestStatus.REJECTED
    await AuditService(session).log_action(
        actor_user_id=actor.id,
        action="event_request.status_updated",
        entity_type="event_request",
        entity_id=req.id,
        old_values={"status": old_status},
        new_values={"status": req.status.value},
    )
    await session.commit()

    if sse_bus is not None:
        await sse_bus.publish(
            channels=["admin", "waiters"],
            event="event_request.updated",
            data={"event_id": req.id, "status": req.status.value, "actor": actor.full_name},
        )

    who = _actor_label(callback, actor)
    label = "Tasdiqladi" if is_confirm else "Rad etdi"
    if callback.message is not None and isinstance(callback.message, Message):
        base_text = callback.message.text or f"Tadbir #{req.id}"
        await callback.message.edit_text(f"{base_text}\n\n{label}: {who}")
    await callback.answer(f"Tadbir #{req.id}: {req.status.value}")


@bot_staff_router.callback_query(F.data.startswith("kitchen_order:"))
async def handle_kitchen_order_action(
    callback: CallbackQuery,
    session: AsyncSession,
    settings: Settings,
    redis: object = None,
    sse_bus: SseEventBus | None = None,
) -> None:
    """Kitchen/manager clicks [Qabul] [Tayyor] [Bekor] in kitchen group."""
    if callback.data is None:
        return
    actor = await _resolve_staff_actor(
        callback=callback,
        session=session,
        settings=settings,
        allowed_roles=(UserRole.KITCHEN, UserRole.MANAGER, UserRole.OWNER),
    )
    if actor is None:
        await callback.answer("Faqat oshxona yoki menejer boshqara oladi.", show_alert=True)
        return

    _, order_id_str, target_status_str = callback.data.split(":", 2)
    order_id = int(order_id_str)
    target_status = OrderStatus(target_status_str)

    order_service = OrderService(
        session=session,
        settings=settings,
        redis=redis,
        sse_bus=sse_bus,
    )
    order = await order_service.update_order_status(
        order_id=order_id,
        new_status=target_status,
        staff=actor,
    )
    await session.commit()

    who = _actor_label(callback, actor)
    next_kb: InlineKeyboardMarkup | None = None
    if order.status == OrderStatus.ACCEPTED:
        next_kb = InlineKeyboardMarkup(
            inline_keyboard=[
                [
                    InlineKeyboardButton(
                        text="Tayyor",
                        callback_data=f"kitchen_order:{order.id}:ready",
                    ),
                    InlineKeyboardButton(
                        text="Bekor",
                        callback_data=f"kitchen_order:{order.id}:cancelled",
                    ),
                ]
            ]
        )

    if callback.message is not None and isinstance(callback.message, Message):
        base_text = (callback.message.text or f"Buyurtma #{order.id}").split("\n\nHolat:")[0]
        await callback.message.edit_text(
            f"{base_text}\n\nHolat: {order.status.value} ({who})",
            reply_markup=next_kb,
        )
    await callback.answer(f"Buyurtma #{order.id}: {order.status.value}")
