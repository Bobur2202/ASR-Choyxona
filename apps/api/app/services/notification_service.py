from datetime import UTC, datetime
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.messages import render_bot_message
from app.core.config import Settings
from app.core.logging import get_logger
from app.models.booking import Booking, EventRequest
from app.models.engagement import Notification
from app.models.enums import NotificationStatus, UserRole, WaiterCallType
from app.models.menu import MenuItem
from app.models.order import Order, WaiterCall
from app.models.space import Space
from app.models.user import User

logger = get_logger(__name__)


class NotificationService:
    """Notification dispatcher and DB audit log for Telegram customer & group alerts."""

    def __init__(self, *, session: AsyncSession, settings: Settings) -> None:
        self.session = session
        self.settings = settings

    async def _send_telegram_message(
        self,
        *,
        chat_id: int,
        text: str,
        reply_markup: dict[str, Any] | None = None,
    ) -> tuple[NotificationStatus, str | None]:
        if not self.settings.telegram_bot_token:
            logger.info("telegram_notification_skipped_no_token", chat_id=chat_id)
            return NotificationStatus.PENDING, "BOT_TOKEN_NOT_CONFIGURED"

        payload: dict[str, Any] = {
            "chat_id": chat_id,
            "text": text,
        }
        if reply_markup is not None:
            payload["reply_markup"] = reply_markup

        url = f"https://api.telegram.org/bot{self.settings.telegram_bot_token}/sendMessage"
        try:
            async with httpx.AsyncClient() as client:
                resp = await client.post(url, json=payload, timeout=10.0)
                if resp.status_code == 403:
                    logger.warning("telegram_user_blocked_bot", chat_id=chat_id)
                    return NotificationStatus.FAILED, "BOT_BLOCKED_BY_USER"
                resp.raise_for_status()
            return NotificationStatus.SENT, None
        except httpx.HTTPStatusError as exc:
            if exc.response.status_code == 403:
                logger.warning("telegram_user_blocked_bot", chat_id=chat_id)
                return NotificationStatus.FAILED, "BOT_BLOCKED_BY_USER"
            logger.warning("telegram_notification_failed", chat_id=chat_id, error=str(exc))
            return NotificationStatus.FAILED, str(exc)
        except Exception as exc:
            logger.warning("telegram_notification_failed", chat_id=chat_id, error=str(exc))
            return NotificationStatus.FAILED, str(exc)

    async def _record_and_dispatch(
        self,
        *,
        user_id: int | None,
        chat_id: int | None,
        template_key: str,
        payload: dict[str, Any],
        text: str,
        reply_markup: dict[str, Any] | None = None,
    ) -> Notification:
        notif_status = NotificationStatus.PENDING
        error_message: str | None = None
        if chat_id is not None:
            notif_status, error_message = await self._send_telegram_message(
                chat_id=chat_id,
                text=text,
                reply_markup=reply_markup,
            )

        notification = Notification(
            user_id=user_id,
            channel="telegram",
            recipient=str(chat_id) if chat_id is not None else "in_app",
            template_key=template_key,
            payload=payload,
            status=notif_status,
            sent_at=datetime.now(UTC) if notif_status == NotificationStatus.SENT else None,
            error_message=error_message,
        )
        self.session.add(notification)
        await self.session.flush()
        return notification

    async def _get_user_chat_and_lang(self, user_id: int | None) -> tuple[int | None, str]:
        if user_id is None:
            return None, "uz"
        user = (
            await self.session.execute(select(User).where(User.id == user_id))
        ).scalar_one_or_none()
        if user is None:
            return None, "uz"
        return user.telegram_id, user.language

    async def _get_space_name(self, space_id: int | None, lang: str = "uz") -> str:
        if space_id is None:
            return "-"
        space = (
            await self.session.execute(select(Space).where(Space.id == space_id))
        ).scalar_one_or_none()
        if space is None:
            return f"#{space_id}"
        if lang == "ru" and space.name_ru:
            return space.name_ru
        if lang == "en" and space.name_en:
            return space.name_en
        return space.name_uz

    async def has_notification_for_booking(self, *, template_key: str, booking_id: int) -> bool:
        rows = (
            await self.session.execute(
                select(Notification).where(Notification.template_key == template_key)
            )
        ).scalars().all()
        return any(row.payload.get("booking_id") == booking_id for row in rows)

    async def notify_booking_received(self, booking: Booking) -> list[Notification]:
        sent_rows: list[Notification] = []
        chat_id, lang = await self._get_user_chat_and_lang(booking.user_id)
        space_name = await self._get_space_name(booking.space_id, lang)
        guest_text = render_bot_message(
            "booking_received",
            lang,
            booking_id=booking.id,
            space_name=space_name,
            guests_count=booking.guests_count,
        )
        sent_rows.append(
            await self._record_and_dispatch(
                user_id=booking.user_id,
                chat_id=chat_id,
                template_key="booking_received",
                payload={"booking_id": booking.id, "space_id": booking.space_id},
                text=guest_text,
            )
        )

        if self.settings.telegram_staff_chat_id is not None:
            start_local = booking.during.start_utc.astimezone(
                ZoneInfo(self.settings.app_timezone)
            ).strftime("%Y-%m-%d %H:%M")
            staff_space_name = await self._get_space_name(booking.space_id, "uz")
            staff_text = render_bot_message(
                "staff_new_booking",
                "uz",
                booking_id=booking.id,
                space_name=staff_space_name,
                guest_name=booking.guest_name,
                guest_phone=booking.guest_phone,
                guests_count=booking.guests_count,
                start_local=start_local,
            )
            staff_kb = {
                "inline_keyboard": [
                    [
                        {
                            "text": "Tasdiqlash",
                            "callback_data": f"staff_booking_confirm:{booking.id}",
                        },
                        {
                            "text": "Rad etish",
                            "callback_data": f"staff_booking_reject:{booking.id}",
                        },
                    ]
                ]
            }
            sent_rows.append(
                await self._record_and_dispatch(
                    user_id=None,
                    chat_id=self.settings.telegram_staff_chat_id,
                    template_key="staff_new_booking",
                    payload={"booking_id": booking.id},
                    text=staff_text,
                    reply_markup=staff_kb,
                )
            )
        return sent_rows

    async def notify_booking_confirmed(self, booking: Booking) -> Notification:
        chat_id, lang = await self._get_user_chat_and_lang(booking.user_id)
        space_name = await self._get_space_name(booking.space_id, lang)
        text = render_bot_message(
            "booking_confirmed",
            lang,
            booking_id=booking.id,
            space_name=space_name,
            guests_count=booking.guests_count,
        )
        return await self._record_and_dispatch(
            user_id=booking.user_id,
            chat_id=chat_id,
            template_key="booking_confirmed",
            payload={"booking_id": booking.id, "space_id": booking.space_id},
            text=text,
        )

    async def notify_booking_rejected(
        self, booking: Booking, *, reason: str | None = None
    ) -> Notification:
        chat_id, lang = await self._get_user_chat_and_lang(booking.user_id)
        reason_part = f" ({reason})" if reason else ""
        text = render_bot_message(
            "booking_rejected",
            lang,
            booking_id=booking.id,
            reason_part=reason_part,
        )
        return await self._record_and_dispatch(
            user_id=booking.user_id,
            chat_id=chat_id,
            template_key="booking_rejected",
            payload={"booking_id": booking.id, "reason": reason},
            text=text,
        )

    async def notify_staff_new_event_request(
        self, event_request: EventRequest
    ) -> Notification | None:
        if self.settings.telegram_staff_chat_id is None:
            return None
        text = render_bot_message(
            "staff_new_event",
            "uz",
            event_id=event_request.id,
            event_type=event_request.event_type,
            event_date=event_request.event_date.isoformat(),
            guests_count=event_request.guests_count,
            name=event_request.name,
            phone=event_request.phone,
        )
        reply_markup = {
            "inline_keyboard": [
                [
                    {
                        "text": "Tasdiqlash",
                        "callback_data": f"staff_event_confirm:{event_request.id}",
                    },
                    {
                        "text": "Rad etish",
                        "callback_data": f"staff_event_reject:{event_request.id}",
                    },
                ]
            ]
        }
        return await self._record_and_dispatch(
            user_id=None,
            chat_id=self.settings.telegram_staff_chat_id,
            template_key="staff_new_event",
            payload={"event_request_id": event_request.id},
            text=text,
            reply_markup=reply_markup,
        )

    async def notify_kitchen_new_order(self, order: Order) -> Notification | None:
        if self.settings.telegram_kitchen_chat_id is None:
            return None
        space_name = await self._get_space_name(order.space_id, "uz")
        item_lines: list[str] = []
        for line in order.items:
            dish = (
                await self.session.execute(select(MenuItem).where(MenuItem.id == line.item_id))
            ).scalar_one_or_none()
            dish_name = dish.name_uz if dish is not None else f"#{line.item_id}"
            item_lines.append(f"- {dish_name} x {line.quantity}")

        text = render_bot_message(
            "kitchen_new_order",
            "uz",
            order_id=order.id,
            order_type=order.type.value,
            space_name=space_name,
            items_text="\n".join(item_lines) or "-",
        )
        reply_markup = {
            "inline_keyboard": [
                [
                    {
                        "text": "Qabul",
                        "callback_data": f"kitchen_order:{order.id}:accepted",
                    },
                    {
                        "text": "Tayyor",
                        "callback_data": f"kitchen_order:{order.id}:ready",
                    },
                    {
                        "text": "Bekor",
                        "callback_data": f"kitchen_order:{order.id}:cancelled",
                    },
                ]
            ]
        }
        return await self._record_and_dispatch(
            user_id=None,
            chat_id=self.settings.telegram_kitchen_chat_id,
            template_key="kitchen_new_order",
            payload={"order_id": order.id, "space_id": order.space_id},
            text=text,
            reply_markup=reply_markup,
        )

    async def notify_staff_waiter_call(
        self,
        *,
        call: WaiterCall,
        space_id: int,
    ) -> Notification | None:
        if self.settings.telegram_staff_chat_id is None:
            return None
        space_name = await self._get_space_name(space_id, "uz")
        call_label = render_bot_message(
            "call_waiter" if call.type == WaiterCallType.WAITER else "call_bill",
            "uz",
        )
        text = render_bot_message(
            "staff_waiter_call",
            "uz",
            call_type_label=call_label,
            space_name=space_name,
            session_id=call.session_id,
        )
        return await self._record_and_dispatch(
            user_id=None,
            chat_id=self.settings.telegram_staff_chat_id,
            template_key="staff_waiter_call",
            payload={"call_id": call.id, "space_id": space_id, "space_name": space_name},
            text=text,
        )

    async def notify_managers_pending_booking(self, booking: Booking) -> list[Notification]:
        managers = (
            await self.session.execute(
                select(User).where(
                    User.role.in_((UserRole.MANAGER, UserRole.OWNER)),
                    User.is_active.is_(True),
                    User.telegram_id.is_not(None),
                )
            )
        ).scalars().all()

        targets: list[tuple[int | None, int]] = [
            (m.id, int(m.telegram_id)) for m in managers if m.telegram_id is not None
        ]
        if (
            self.settings.telegram_owner_id is not None
            and all(cid != self.settings.telegram_owner_id for _, cid in targets)
        ):
            targets.append((None, self.settings.telegram_owner_id))
        if (
            self.settings.telegram_staff_chat_id is not None
            and all(cid != self.settings.telegram_staff_chat_id for _, cid in targets)
        ):
            targets.append((None, self.settings.telegram_staff_chat_id))

        text = render_bot_message(
            "staff_pending_reminder",
            "uz",
            booking_id=booking.id,
            guest_name=booking.guest_name,
            guests_count=booking.guests_count,
        )
        sent_rows: list[Notification] = []
        for uid, chat_id in targets:
            row = await self._record_and_dispatch(
                user_id=uid,
                chat_id=chat_id,
                template_key="pending_manager_reminder",
                payload={"booking_id": booking.id},
                text=text,
            )
            sent_rows.append(row)
        return sent_rows

    async def send_two_hour_checkin_reminder(self, booking: Booking) -> Notification:
        chat_id, lang = await self._get_user_chat_and_lang(booking.user_id)
        text = render_bot_message("reminder_2h", lang, booking_id=booking.id)
        reply_markup = {
            "inline_keyboard": [
                [
                    {
                        "text": render_bot_message("btn_arriving", lang),
                        "callback_data": f"booking_checkin:{booking.id}",
                    },
                    {
                        "text": render_bot_message("btn_cancel", lang),
                        "callback_data": f"booking_cancel:{booking.id}",
                    },
                ]
            ]
        }
        return await self._record_and_dispatch(
            user_id=booking.user_id,
            chat_id=chat_id,
            template_key="booking_2h_reminder",
            payload={"booking_id": booking.id},
            text=text,
            reply_markup=reply_markup,
        )

    async def send_post_visit_review_request(self, booking: Booking) -> Notification:
        chat_id, lang = await self._get_user_chat_and_lang(booking.user_id)
        text = render_bot_message("review_prompt", lang, booking_id=booking.id)
        reply_markup = {
            "inline_keyboard": [
                [
                    {"text": f"{star} ⭐", "callback_data": f"review:{booking.id}:{star}"}
                    for star in range(1, 6)
                ]
            ]
        }
        return await self._record_and_dispatch(
            user_id=booking.user_id,
            chat_id=chat_id,
            template_key="booking_review_request",
            payload={"booking_id": booking.id},
            text=text,
            reply_markup=reply_markup,
        )
