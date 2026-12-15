from dataclasses import dataclass
from typing import Any, Literal, Protocol

import httpx

from app.core.config import Settings
from app.core.exceptions import BadRequestException
from app.core.logging import get_logger

logger = get_logger(__name__)

ESKIZ_TOKEN_REDIS_KEY = "auth:sms:eskiz:token"


@dataclass(frozen=True)
class OtpDispatchResult:
    """Outcome of dispatching an OTP code via Telegram bot or SMS."""

    channel: Literal["telegram", "sms"]
    deep_link: str | None = None
    delivered: bool = True


class OtpProvider(Protocol):
    """Pluggable OTP delivery adapter interface."""

    async def send_otp(
        self,
        *,
        phone: str,
        code: str,
        link_token: str | None = None,
    ) -> OtpDispatchResult: ...


class TelegramDeepLinkOtpProvider:
    """Primary OTP channel: user opens Telegram bot deep-link and receives code."""

    def __init__(self, bot_username: str) -> None:
        self.bot_username = bot_username.lstrip("@") or "asr_choyxonasi_bot"

    async def send_otp(
        self,
        *,
        phone: str,
        code: str,
        link_token: str | None = None,
    ) -> OtpDispatchResult:
        token = link_token or ""
        deep_link = f"https://t.me/{self.bot_username}?start=otp_{token}"
        logger.info("otp_telegram_deeplink_prepared", phone_suffix=phone[-4:])
        return OtpDispatchResult(
            channel="telegram",
            deep_link=deep_link,
            delivered=True,
        )


class EskizSmsProvider:
    """Backup SMS adapter for Eskiz.uz REST API."""

    def __init__(self, settings: Settings, redis: Any) -> None:
        self.settings = settings
        self.redis = redis

    async def _get_token(self, client: httpx.AsyncClient) -> str:
        cached = await self.redis.get(ESKIZ_TOKEN_REDIS_KEY)
        if isinstance(cached, bytes):
            cached = cached.decode("utf-8")
        if cached:
            return str(cached)

        response = await client.post(
            f"{self.settings.eskiz_base_url.rstrip('/')}/auth/login",
            data={
                "email": self.settings.eskiz_email,
                "password": self.settings.eskiz_password,
            },
            timeout=10.0,
        )
        response.raise_for_status()
        body = response.json()
        token = str(body["data"]["token"])
        # Eskiz tokens stay valid for ~30 days; cache for 24h
        await self.redis.set(ESKIZ_TOKEN_REDIS_KEY, token, ex=86400)
        return token

    async def send_otp(
        self,
        *,
        phone: str,
        code: str,
        link_token: str | None = None,
    ) -> OtpDispatchResult:
        if not self.settings.eskiz_email or not self.settings.eskiz_password:
            raise BadRequestException(
                code="SMS_PROVIDER_NOT_CONFIGURED",
                message="Eskiz SMS hisobi sozlanmagan.",
            )

        mobile_phone = phone.lstrip("+")
        message = f"ASR Choyxonasi tasdiqlash kodi: {code}"

        async with httpx.AsyncClient() as client:
            token = await self._get_token(client)
            resp = await client.post(
                f"{self.settings.eskiz_base_url.rstrip('/')}/message/sms/send",
                headers={"Authorization": f"Bearer {token}"},
                data={
                    "mobile_phone": mobile_phone,
                    "message": message,
                    "from": self.settings.eskiz_sender_id,
                },
                timeout=10.0,
            )
            if resp.status_code == 401:
                await self.redis.delete(ESKIZ_TOKEN_REDIS_KEY)
                token = await self._get_token(client)
                resp = await client.post(
                    f"{self.settings.eskiz_base_url.rstrip('/')}/message/sms/send",
                    headers={"Authorization": f"Bearer {token}"},
                    data={
                        "mobile_phone": mobile_phone,
                        "message": message,
                        "from": self.settings.eskiz_sender_id,
                    },
                    timeout=10.0,
                )
            resp.raise_for_status()

        logger.info("otp_sms_sent_eskiz", phone_suffix=phone[-4:])
        return OtpDispatchResult(channel="sms", deep_link=None, delivered=True)


def build_otp_provider(
    *,
    channel: Literal["telegram", "sms"],
    settings: Settings,
    redis: Any,
) -> OtpProvider:
    """Resolve pluggable OTP provider based on channel and environment configuration."""
    if channel == "sms":
        if settings.sms_provider != "eskiz":
            raise BadRequestException(
                code="SMS_PROVIDER_DISABLED",
                message="Zaxira SMS provayderi yoqilmagan. Telegram bot orqali kiring.",
            )
        return EskizSmsProvider(settings=settings, redis=redis)
    return TelegramDeepLinkOtpProvider(bot_username=settings.telegram_bot_username)
