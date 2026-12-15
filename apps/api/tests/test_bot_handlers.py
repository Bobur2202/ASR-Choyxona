import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from typing import Any

import httpx
import pytest
from app.bot.auth_handlers import handle_language_switch, handle_shared_contact, handle_start
from app.bot.booking_handlers import (
    handle_booking_checkin,
    handle_post_visit_review,
)
from app.bot.staff_handlers import (
    handle_kitchen_order_action,
    handle_staff_booking_confirm,
    handle_staff_booking_reject,
    handle_staff_event_decision,
)
from app.core.config import Settings
from app.core.sse import SseEventBus
from app.models.booking import Booking, EventRequest
from app.models.engagement import Notification, Review
from app.models.enums import (
    BookingPurpose,
    BookingSource,
    BookingStatus,
    EventRequestStatus,
    NotificationStatus,
    OrderStatus,
    OrderType,
    UserRole,
    WaiterCallStatus,
    WaiterCallType,
)
from app.models.menu import MenuItem
from app.models.order import Order, OrderItem, WaiterCall
from app.models.space import Space
from app.models.types import TimeRange
from app.models.user import User
from app.services.auth_service import TG_OTP_LINK_PREFIX
from app.services.notification_service import NotificationService
from app.workers.booking_jobs import run_post_visit_review_requests
from httpx import AsyncClient
from seeds.seed import seed_database
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


def _fake_tg_user(
    tg_id: int,
    *,
    first_name: str = "Ali",
    last_name: str = "Valiyev",
    username: str | None = "alivaliyev",
    language_code: str = "uz",
) -> SimpleNamespace:
    return SimpleNamespace(
        id=tg_id,
        first_name=first_name,
        last_name=last_name,
        username=username,
        full_name=f"{first_name} {last_name}".strip(),
        language_code=language_code,
    )


class FakeBotMessage:
    def __init__(self, *, text: str = "", tg_user: Any = None, contact: Any = None) -> None:
        self.text = text
        self.from_user = tg_user
        self.contact = contact
        self.answers: list[dict[str, Any]] = []
        self.edits: list[dict[str, Any]] = []

    async def answer(self, text: str, **kwargs: Any) -> None:
        self.answers.append({"text": text, **kwargs})

    async def edit_text(self, text: str, **kwargs: Any) -> None:
        self.edits.append({"text": text, **kwargs})


class FakeCallbackQuery:
    def __init__(
        self,
        *,
        data: str,
        tg_user: Any,
        message_text: str = "Xabar",
    ) -> None:
        self.data = data
        self.from_user = tg_user
        self.message = FakeBotMessage(text=message_text, tg_user=tg_user)
        # Note: staff_handlers checks isinstance(..., Message), so test direct edit hook via stub
        self.answered: list[dict[str, Any]] = []

    async def answer(self, text: str = "", show_alert: bool = False) -> None:
        self.answered.append({"text": text, "show_alert": show_alert})


async def test_customer_bot_start_language_contact_and_otp_deeplink(
    db_session: AsyncSession,
    fake_redis: object,
    test_settings: Settings,
) -> None:
    tg_user = _fake_tg_user(600001, first_name="Jasur", last_name="")
    msg = FakeBotMessage(text="/start", tg_user=tg_user)

    await handle_start(msg, db_session, fake_redis, test_settings)  # type: ignore[arg-type]
    assert len(msg.answers) == 2
    assert "ASR Choyxonasi" in msg.answers[0]["text"]
    assert msg.answers[0]["reply_markup"] is not None

    # Switch language to Russian
    cb = FakeCallbackQuery(data="lang:ru", tg_user=tg_user)
    await handle_language_switch(cb, db_session, test_settings)  # type: ignore[arg-type]
    user = (
        await db_session.execute(select(User).where(User.telegram_id == 600001))
    ).scalar_one()
    assert user.language == "ru"
    assert cb.answered[0]["text"] == "Язык изменён на русский."

    # Request OTP deep-link flow -> /start otp_<token> + contact share -> receives 6-digit OTP
    link_token = "tok123abc"
    await fake_redis.set(  # type: ignore[attr-defined]
        f"{TG_OTP_LINK_PREFIX}{link_token}",
        json.dumps({"phone": "+998901234567", "code": "482910"}),
        ex=300,
    )
    deep_msg = FakeBotMessage(text=f"/start otp_{link_token}", tg_user=tg_user)
    await handle_start(deep_msg, db_session, fake_redis, test_settings)  # type: ignore[arg-type]
    assert "отправьте свой номер" in deep_msg.answers[0]["text"].lower()

    contact_msg = FakeBotMessage(
        text="",
        tg_user=tg_user,
        contact=SimpleNamespace(phone_number="+998 90 123 45 67"),
    )
    await handle_shared_contact(
        contact_msg,  # type: ignore[arg-type]
        db_session,
        fake_redis,
        test_settings,
    )
    assert "482910" in contact_msg.answers[0]["text"]
    await db_session.refresh(user)
    assert user.phone == "+998901234567"
    assert user.phone_verified is True


async def test_staff_and_kitchen_callbacks_update_db_sse_and_audit(
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    room_1 = (await db_session.execute(select(Space).where(Space.code == "room-1"))).scalar_one()
    dish = (
        await db_session.execute(
            select(MenuItem).where(MenuItem.price_tiyin.is_not(None))
        )
    ).scalars().first()
    assert dish is not None

    guest = User(
        telegram_id=610001,
        phone="+998901112233",
        phone_verified=True,
        full_name="Mijoz",
        language="uz",
        role=UserRole.CLIENT,
    )
    manager = User(
        telegram_id=610002,
        phone="+998901112200",
        phone_verified=True,
        full_name="Menejer Aziz",
        language="uz",
        role=UserRole.MANAGER,
    )
    chef = User(
        telegram_id=610003,
        phone="+998901112201",
        phone_verified=True,
        full_name="Bosh Oshpaz",
        language="uz",
        role=UserRole.KITCHEN,
    )
    db_session.add_all([guest, manager, chef])
    await db_session.flush()

    booking = Booking(
        space_id=room_1.id,
        user_id=guest.id,
        guest_name="Mijoz",
        guest_phone="+998901112233",
        during=TimeRange(
            start=datetime(2026, 12, 30, 13, 0, tzinfo=UTC),
            end=datetime(2026, 12, 30, 15, 0, tzinfo=UTC),
        ),
        guests_count=10,
        status=BookingStatus.PENDING,
        source=BookingSource.TMA,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
    )
    booking_reject = Booking(
        space_id=room_1.id,
        user_id=guest.id,
        guest_name="Rad",
        guest_phone="+998901112244",
        during=TimeRange(
            start=datetime(2026, 12, 30, 16, 0, tzinfo=UTC),
            end=datetime(2026, 12, 30, 18, 0, tzinfo=UTC),
        ),
        guests_count=8,
        status=BookingStatus.PENDING,
        source=BookingSource.WEB,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
    )
    ev = EventRequest(
        event_type="Tug'ilgan kun",
        event_date=datetime(2026, 12, 31, tzinfo=UTC).date(),
        guests_count=45,
        name="Farrux",
        phone="+998905556677",
        status=EventRequestStatus.NEW,
    )
    order = Order(
        type=OrderType.DINE_IN,
        space_id=room_1.id,
        user_id=guest.id,
        status=OrderStatus.NEW,
        total_tiyin=5_000_000,
        paid=False,
        items=[OrderItem(item_id=dish.id, quantity=1, price_at_time_tiyin=5_000_000)],
    )
    db_session.add_all([booking, booking_reject, ev, order])
    await db_session.commit()

    bus = SseEventBus()

    # Non-manager client cannot confirm booking
    unauth_cb = FakeCallbackQuery(
        data=f"staff_booking_confirm:{booking.id}",
        tg_user=_fake_tg_user(610001),
    )
    await handle_staff_booking_confirm(
        unauth_cb,  # type: ignore[arg-type]
        db_session,
        test_settings,
        bus,
    )
    assert unauth_cb.answered[0]["show_alert"] is True
    await db_session.refresh(booking)
    assert booking.status == BookingStatus.PENDING

    # Manager confirms booking -> CONFIRMED + SSE emitted
    mgr_user = _fake_tg_user(610002, first_name="Menejer", last_name="Aziz", username="aziz_mgr")
    confirm_cb = FakeCallbackQuery(data=f"staff_booking_confirm:{booking.id}", tg_user=mgr_user)
    await handle_staff_booking_confirm(
        confirm_cb,  # type: ignore[arg-type]
        db_session,
        test_settings,
        bus,
    )
    await db_session.refresh(booking)
    assert booking.status == BookingStatus.CONFIRMED
    assert any("booking.status_updated" in frame for frame in bus.recent_events("admin"))

    # Manager rejects second booking -> CANCELLED
    reject_cb = FakeCallbackQuery(
        data=f"staff_booking_reject:{booking_reject.id}",
        tg_user=mgr_user,
    )
    await handle_staff_booking_reject(
        reject_cb,  # type: ignore[arg-type]
        db_session,
        test_settings,
        bus,
    )
    await db_session.refresh(booking_reject)
    assert booking_reject.status == BookingStatus.CANCELLED

    # Manager confirms event request
    ev_cb = FakeCallbackQuery(data=f"staff_event_confirm:{ev.id}", tg_user=mgr_user)
    await handle_staff_event_decision(
        ev_cb,  # type: ignore[arg-type]
        db_session,
        test_settings,
        bus,
    )
    await db_session.refresh(ev)
    assert ev.status == EventRequestStatus.CONFIRMED

    # Kitchen accepts & marks ready
    chef_user = _fake_tg_user(610003, first_name="Bosh", last_name="Oshpaz")
    acc_cb = FakeCallbackQuery(data=f"kitchen_order:{order.id}:accepted", tg_user=chef_user)
    await handle_kitchen_order_action(
        acc_cb,  # type: ignore[arg-type]
        db_session,
        test_settings,
        None,
        bus,
    )
    await db_session.refresh(order)
    assert order.status == OrderStatus.ACCEPTED

    ready_cb = FakeCallbackQuery(data=f"kitchen_order:{order.id}:ready", tg_user=chef_user)
    await handle_kitchen_order_action(
        ready_cb,  # type: ignore[arg-type]
        db_session,
        test_settings,
        None,
        bus,
    )
    await db_session.refresh(order)
    assert order.status == OrderStatus.READY
    assert any("order.status_updated" in frame for frame in bus.recent_events("waiters"))


async def test_blocked_user_handled_gracefully_waiter_call_room_name_and_reviews(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await seed_database(db_session)
    room_1 = (await db_session.execute(select(Space).where(Space.code == "room-1"))).scalar_one()

    guest = User(
        telegram_id=620001,
        phone="+998906667788",
        phone_verified=True,
        full_name="Bloklagan Mijoz",
        language="uz",
        role=UserRole.CLIENT,
    )
    db_session.add(guest)
    await db_session.flush()

    now_utc = datetime(2026, 12, 31, 16, 0, tzinfo=UTC)
    visited_booking = Booking(
        space_id=room_1.id,
        user_id=guest.id,
        guest_name="Bloklagan Mijoz",
        guest_phone="+998906667788",
        during=TimeRange(
            start=now_utc - timedelta(hours=4),
            end=now_utc - timedelta(hours=2),  # ended exactly 2 hours ago
        ),
        guests_count=6,
        status=BookingStatus.COMPLETED,
        source=BookingSource.TMA,
        purpose=BookingPurpose.REGULAR,
        is_exclusive=True,
    )
    db_session.add(visited_booking)
    await db_session.commit()

    # Simulate Telegram API returning 403 Forbidden (bot blocked by user)
    def blocked_handler(request: httpx.Request) -> httpx.Response:
        if "sendMessage" in str(request.url):
            body = json.loads(request.content.decode("utf-8"))
            if body.get("chat_id") == 620001:
                return httpx.Response(
                    403,
                    json={"ok": False, "description": "Forbidden: bot was blocked by the user"},
                )
            return httpx.Response(200, json={"ok": True, "result": {"message_id": 1}})
        return httpx.Response(404)

    transport = httpx.MockTransport(blocked_handler)
    orig_client = httpx.AsyncClient

    def patched_client(*args: object, **kwargs: object) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return orig_client(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(httpx, "AsyncClient", patched_client)

    settings = Settings(
        app_env="test",
        telegram_bot_token="123456:TOKEN",
        telegram_staff_chat_id=-100111222333,
        telegram_kitchen_chat_id=-100444555666,
        telegram_webhook_secret="my-secret",
    )
    notifier = NotificationService(session=db_session, settings=settings)

    # Blocked user notification does NOT raise; marks FAILED + BOT_BLOCKED_BY_USER
    blocked_notif = await notifier.notify_booking_confirmed(visited_booking)
    assert blocked_notif.status == NotificationStatus.FAILED
    assert blocked_notif.error_message == "BOT_BLOCKED_BY_USER"

    # Waiter call message includes room name
    call = WaiterCall(
        session_id=1,
        type=WaiterCallType.BILL,
        status=WaiterCallStatus.PENDING,
    )
    staff_notif = await notifier.notify_staff_waiter_call(call=call, space_id=room_1.id)
    assert staff_notif is not None
    assert staff_notif.status == NotificationStatus.SENT
    assert staff_notif.payload["space_name"] == room_1.name_uz

    # 2h post-visit review job runs cleanly
    sent_reviews = await run_post_visit_review_requests(db_session, settings, now_utc=now_utc)
    assert sent_reviews == 1

    # Guest taps 5-star review callback -> Review row saved
    review_cb = FakeCallbackQuery(
        data=f"review:{visited_booking.id}:5",
        tg_user=_fake_tg_user(620001),
    )
    await handle_post_visit_review(review_cb, db_session)  # type: ignore[arg-type]
    rev = (
        await db_session.execute(select(Review).where(Review.booking_id == visited_booking.id))
    ).scalar_one()
    assert rev.rating == 5

    # Webhook endpoint validates secret header
    test_wh_settings = Settings(
        app_env="test",
        telegram_bot_token="123456:TOKEN",
        telegram_webhook_secret="expected-secret",
    )
    client._transport.app.state.settings = test_wh_settings  # type: ignore[union-attr]
    bad_wh = await client.post(
        "/api/v1/bot/webhook",
        headers={"X-Telegram-Bot-Api-Secret-Token": "wrong-secret"},
        json={"update_id": 1},
    )
    assert bad_wh.status_code == 401
    assert bad_wh.json()["code"] == "INVALID_WEBHOOK_SECRET"

    checkin_cb = FakeCallbackQuery(
        data=f"booking_checkin:{visited_booking.id}",
        tg_user=_fake_tg_user(620001),
    )
    await handle_booking_checkin(checkin_cb, db_session, None)  # type: ignore[arg-type]
    assert len(checkin_cb.answered) == 1

    # Confirm Notification query works
    assert (
        await db_session.execute(select(Notification).where(Notification.id == blocked_notif.id))
    ).scalar_one().error_message == "BOT_BLOCKED_BY_USER"
