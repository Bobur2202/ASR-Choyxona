import json
from typing import Any

from aiogram import F, Router
from aiogram.filters import CommandStart
from aiogram.types import (
    CallbackQuery,
    InlineKeyboardButton,
    InlineKeyboardMarkup,
    KeyboardButton,
    Message,
    ReplyKeyboardMarkup,
    ReplyKeyboardRemove,
    WebAppInfo,
)
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.messages import render_bot_message
from app.core.config import Settings
from app.core.security import normalize_uz_phone
from app.models.enums import UserRole
from app.models.user import User
from app.repositories.user_repository import UserRepository, pick_higher_role
from app.services.auth_service import TG_OTP_LINK_PREFIX

bot_auth_router = Router(name="auth")
TG_PENDING_CONTACT_PREFIX = "auth:tg_pending_contact:"


def _build_welcome_inline_keyboard(settings: Settings, lang: str) -> InlineKeyboardMarkup:
    rows: list[list[InlineKeyboardButton]] = [
        [
            InlineKeyboardButton(text="O'zbekcha", callback_data="lang:uz"),
            InlineKeyboardButton(text="Русский", callback_data="lang:ru"),
            InlineKeyboardButton(text="English", callback_data="lang:en"),
        ]
    ]
    if settings.telegram_webapp_url.startswith("https://"):
        rows.append(
            [
                InlineKeyboardButton(
                    text=render_bot_message("open_tma", lang),
                    web_app=WebAppInfo(url=settings.telegram_webapp_url),
                )
            ]
        )
    return InlineKeyboardMarkup(inline_keyboard=rows)


async def _ensure_telegram_user(
    *,
    message_or_cb_user: Any,
    session: AsyncSession,
    settings: Settings,
) -> User:
    repo = UserRepository(session)
    tg_id = int(message_or_cb_user.id)
    user = await repo.get_by_telegram_id(tg_id)
    first = (message_or_cb_user.first_name or "").strip()
    last = (message_or_cb_user.last_name or "").strip()
    full_name = " ".join(p for p in (first, last) if p) or message_or_cb_user.username or "Mehmon"
    raw_lang = str(message_or_cb_user.language_code or "uz").lower()[:2]
    lang = raw_lang if raw_lang in ("uz", "ru", "en") else "uz"
    is_owner = settings.telegram_owner_id is not None and tg_id == settings.telegram_owner_id

    if user is None:
        user = User(
            telegram_id=tg_id,
            phone=None,
            phone_verified=False,
            full_name=full_name,
            language=lang,
            role=UserRole.OWNER if is_owner else UserRole.CLIENT,
        )
        await repo.add_user(user)
    else:
        if is_owner:
            user.role = pick_higher_role(user.role, UserRole.OWNER)
        await session.flush()
    return user


@bot_auth_router.message(CommandStart())
async def handle_start(
    message: Message,
    session: AsyncSession,
    redis: Any,
    settings: Settings,
) -> None:
    """Handle /start (plain welcome + language/Mini-App/phone) and /start otp_<token>."""
    if message.from_user is None:
        return

    user = await _ensure_telegram_user(
        message_or_cb_user=message.from_user,
        session=session,
        settings=settings,
    )
    lang = user.language

    text = message.text or ""
    parts = text.split(maxsplit=1)
    arg = parts[1].strip() if len(parts) > 1 else ""

    if arg.startswith("otp_"):
        link_token = arg[len("otp_") :]
        raw_link = await redis.get(f"{TG_OTP_LINK_PREFIX}{link_token}")
        if raw_link is None:
            await session.commit()
            await message.answer(render_bot_message("otp_link_expired", lang))
            return

        await redis.set(
            f"{TG_PENDING_CONTACT_PREFIX}{message.from_user.id}",
            link_token,
            ex=300,
        )
        contact_kb = ReplyKeyboardMarkup(
            keyboard=[
                [
                    KeyboardButton(
                        text=render_bot_message("share_phone_btn", lang),
                        request_contact=True,
                    )
                ],
            ],
            resize_keyboard=True,
            one_time_keyboard=True,
        )
        await session.commit()
        await message.answer(
            render_bot_message("ask_phone_for_otp", lang),
            reply_markup=contact_kb,
        )
        return

    await session.commit()
    await message.answer(
        render_bot_message("welcome", lang),
        reply_markup=_build_welcome_inline_keyboard(settings, lang),
    )
    if not user.phone_verified:
        contact_kb = ReplyKeyboardMarkup(
            keyboard=[
                [
                    KeyboardButton(
                        text=render_bot_message("share_phone_btn", lang),
                        request_contact=True,
                    )
                ],
            ],
            resize_keyboard=True,
            one_time_keyboard=True,
        )
        await message.answer(
            render_bot_message("ask_phone_for_otp", lang),
            reply_markup=contact_kb,
        )


@bot_auth_router.callback_query(F.data.startswith("lang:"))
async def handle_language_switch(
    callback: CallbackQuery,
    session: AsyncSession,
    settings: Settings,
) -> None:
    """Persist user's chosen language (uz/ru/en) and refresh welcome buttons."""
    if callback.data is None or callback.from_user is None:
        return
    new_lang = callback.data.split(":", 1)[1].strip().lower()
    if new_lang not in ("uz", "ru", "en"):
        new_lang = "uz"

    user = await _ensure_telegram_user(
        message_or_cb_user=callback.from_user,
        session=session,
        settings=settings,
    )
    user.language = new_lang
    await session.commit()

    if callback.message is not None and isinstance(callback.message, Message):
        await callback.message.edit_text(
            render_bot_message("welcome", new_lang),
            reply_markup=_build_welcome_inline_keyboard(settings, new_lang),
        )
    await callback.answer(render_bot_message("language_saved", new_lang))


@bot_auth_router.message(F.contact)
async def handle_shared_contact(
    message: Message,
    session: AsyncSession,
    redis: Any,
    settings: Settings,
) -> None:
    """Link +998 contact to Telegram user (merging if needed) and deliver OTP if requested."""
    if message.from_user is None or message.contact is None:
        return

    user = await _ensure_telegram_user(
        message_or_cb_user=message.from_user,
        session=session,
        settings=settings,
    )
    lang = user.language

    try:
        shared_phone = normalize_uz_phone(message.contact.phone_number)
    except Exception:
        await message.answer(
            render_bot_message("otp_uz_only", lang),
            reply_markup=ReplyKeyboardRemove(),
        )
        return

    # Link phone to Telegram account (merging with any web user sharing that phone)
    repo = UserRepository(session)
    existing_phone_user = await repo.get_by_phone(shared_phone)
    if existing_phone_user is not None and existing_phone_user.id != user.id:
        user = await repo.merge_users(primary=existing_phone_user, duplicate=user)
    else:
        user.phone = shared_phone
    user.phone_verified = True

    pending_key = f"{TG_PENDING_CONTACT_PREFIX}{message.from_user.id}"
    link_token_raw = await redis.get(pending_key)
    if link_token_raw is None:
        await session.commit()
        await message.answer(
            render_bot_message("phone_linked", lang, phone=shared_phone),
            reply_markup=ReplyKeyboardRemove(),
        )
        return

    if isinstance(link_token_raw, bytes):
        link_token_raw = link_token_raw.decode("utf-8")

    raw_link = await redis.get(f"{TG_OTP_LINK_PREFIX}{link_token_raw}")
    if raw_link is None:
        await redis.delete(pending_key)
        await session.commit()
        await message.answer(
            render_bot_message("otp_link_expired", lang),
            reply_markup=ReplyKeyboardRemove(),
        )
        return
    if isinstance(raw_link, bytes):
        raw_link = raw_link.decode("utf-8")

    payload = json.loads(raw_link)
    expected_phone = str(payload["phone"])
    otp_code = str(payload["code"])

    if shared_phone != expected_phone:
        await session.commit()
        await message.answer(
            render_bot_message("otp_phone_mismatch", lang),
            reply_markup=ReplyKeyboardRemove(),
        )
        return

    await redis.delete(pending_key)
    await redis.delete(f"{TG_OTP_LINK_PREFIX}{link_token_raw}")
    await session.commit()
    await message.answer(
        render_bot_message("otp_code_sent", lang, code=otp_code),
        reply_markup=ReplyKeyboardRemove(),
    )
