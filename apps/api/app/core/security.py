import hashlib
import hmac
import json
import re
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Literal
from urllib.parse import parse_qsl

import jwt

from app.core.config import Settings
from app.core.exceptions import BadRequestException, UnauthorizedException
from app.models.enums import UserRole

UZ_PHONE_RE = re.compile(r"^\+998\d{9}$")


@dataclass(frozen=True)
class TelegramUserPayload:
    """Verified Telegram user attributes extracted from Mini-App initData."""

    telegram_id: int
    full_name: str
    language: str
    username: str | None = None


def normalize_uz_phone(raw_phone: str) -> str:
    """Normalize and validate Uzbekistan phone numbers (+998XXXXXXXXX)."""
    cleaned = re.sub(r"[\s\-()]+", "", raw_phone.strip())
    if cleaned.startswith("998") and len(cleaned) == 12:
        cleaned = f"+{cleaned}"
    elif cleaned.isdigit() and len(cleaned) == 9:
        cleaned = f"+998{cleaned}"
    if not UZ_PHONE_RE.match(cleaned):
        raise BadRequestException(
            code="INVALID_PHONE",
            message="Telefon raqami +998XXXXXXXXX formatida bo'lishi kerak.",
        )
    return cleaned


def verify_telegram_init_data(
    init_data: str,
    *,
    bot_token: str,
    max_age_seconds: int = 86400,
    now_utc: datetime | None = None,
) -> TelegramUserPayload:
    """Verify Telegram WebApp initData HMAC-SHA256 signature and auth_date freshness."""
    if not bot_token:
        raise UnauthorizedException(
            code="BOT_TOKEN_NOT_CONFIGURED",
            message="Telegram bot tokeni sozlanmagan.",
        )
    if not init_data or not init_data.strip():
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram initData bo'sh bo'lishi mumkin emas.",
        )

    pairs = parse_qsl(init_data, keep_blank_values=True)
    data_map = dict(pairs)
    received_hash = data_map.pop("hash", None)
    if not received_hash:
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram initData imzosi (hash) topilmadi.",
        )

    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(data_map.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    expected_hash = hmac.new(
        secret_key,
        data_check_string.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()

    if not hmac.compare_digest(expected_hash, received_hash):
        raise UnauthorizedException(
            code="INVALID_INIT_DATA_SIGNATURE",
            message="Telegram initData imzosi noto'g'ri.",
        )

    auth_date_raw = data_map.get("auth_date")
    if not auth_date_raw:
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram auth_date topilmadi.",
        )
    try:
        auth_ts = int(auth_date_raw)
    except ValueError as exc:
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram auth_date formati noto'g'ri.",
        ) from exc

    now_ts = int((now_utc or datetime.now(UTC)).timestamp())
    if auth_ts - now_ts > 300:
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram auth_date kelajakdagi vaqtga teng.",
        )
    if now_ts - auth_ts > max_age_seconds:
        raise UnauthorizedException(
            code="EXPIRED_INIT_DATA",
            message="Telegram sessiya muddati tugagan. Mini-App ni qayta oching.",
        )

    user_raw = data_map.get("user")
    if not user_raw:
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram foydalanuvchi ma'lumotlari topilmadi.",
        )
    try:
        user_obj = json.loads(user_raw)
    except json.JSONDecodeError as exc:
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram user JSON formati noto'g'ri.",
        ) from exc

    if not isinstance(user_obj, dict) or "id" not in user_obj:
        raise UnauthorizedException(
            code="INVALID_INIT_DATA",
            message="Telegram user ID topilmadi.",
        )

    first_name = str(user_obj.get("first_name") or "").strip()
    last_name = str(user_obj.get("last_name") or "").strip()
    username = str(user_obj.get("username")).strip() if user_obj.get("username") else None
    full_name = " ".join(part for part in (first_name, last_name) if part) or username or "Mehmon"
    raw_lang = str(user_obj.get("language_code") or "uz").lower()[:2]
    language = raw_lang if raw_lang in ("uz", "ru", "en") else "uz"

    return TelegramUserPayload(
        telegram_id=int(user_obj["id"]),
        full_name=full_name,
        language=language,
        username=username,
    )


def create_access_token(*, user_id: int, role: UserRole, settings: Settings) -> str:
    """Issue short-lived JWT access token (default 15 minutes)."""
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "role": role.value,
        "type": "access",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=settings.access_token_expire_minutes)).timestamp()),
    }
    return str(jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm))


def create_refresh_token(
    *,
    user_id: int,
    jti: str,
    family: str,
    settings: Settings,
) -> str:
    """Issue long-lived rotating refresh JWT stored in an httpOnly cookie."""
    now = datetime.now(UTC)
    payload = {
        "sub": str(user_id),
        "jti": jti,
        "family": family,
        "type": "refresh",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(days=settings.refresh_token_expire_days)).timestamp()),
    }
    return str(jwt.encode(payload, settings.secret_key, algorithm=settings.jwt_algorithm))


def decode_jwt_token(
    token: str,
    *,
    expected_type: Literal["access", "refresh"],
    settings: Settings,
) -> dict[str, Any]:
    """Decode and validate a JWT token and its token type."""
    try:
        payload: dict[str, Any] = jwt.decode(
            token,
            settings.secret_key,
            algorithms=[settings.jwt_algorithm],
        )
    except jwt.ExpiredSignatureError as exc:
        raise UnauthorizedException(
            code="TOKEN_EXPIRED",
            message="Token muddati tugagan.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise UnauthorizedException(
            code="INVALID_TOKEN",
            message="Token yaroqsiz.",
        ) from exc

    if payload.get("type") != expected_type or not payload.get("sub"):
        raise UnauthorizedException(
            code="INVALID_TOKEN",
            message="Token turi mos emas.",
        )
    return payload


def generate_otp_code() -> str:
    """Generate a cryptographically random 6-digit OTP code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_otp_code(phone: str, code: str, secret_key: str) -> str:
    """Hash OTP code with HMAC-SHA256 keyed by app secret."""
    message = f"{phone}:{code}".encode()
    return hmac.new(secret_key.encode("utf-8"), message, hashlib.sha256).hexdigest()


def create_space_qr_token(*, space_id: int, qr_version: int, settings: Settings) -> str:
    """Create HMAC-SHA256 signed static QR payload for a table/room."""
    payload = f"v{qr_version}.{space_id}"
    sig = hmac.new(
        settings.secret_key.encode("utf-8"),
        f"qr:{payload}".encode(),
        hashlib.sha256,
    ).hexdigest()[:32]
    return f"{payload}.{sig}"


def verify_space_qr_token(token: str, *, settings: Settings) -> tuple[int, int]:
    """Verify signed space QR token and return (space_id, qr_version)."""
    parts = token.strip().split(".")
    if len(parts) != 3 or not parts[0].startswith("v"):
        raise UnauthorizedException(
            code="INVALID_QR_TOKEN",
            message="QR kod yaroqsiz.",
        )
    try:
        qr_version = int(parts[0][1:])
        space_id = int(parts[1])
    except ValueError as exc:
        raise UnauthorizedException(
            code="INVALID_QR_TOKEN",
            message="QR kod formati noto'g'ri.",
        ) from exc

    expected_sig = hmac.new(
        settings.secret_key.encode("utf-8"),
        f"qr:v{qr_version}.{space_id}".encode(),
        hashlib.sha256,
    ).hexdigest()[:32]
    if not hmac.compare_digest(expected_sig, parts[2]):
        raise UnauthorizedException(
            code="INVALID_QR_TOKEN",
            message="QR kod imzosi noto'g'ri.",
        )
    return space_id, qr_version
