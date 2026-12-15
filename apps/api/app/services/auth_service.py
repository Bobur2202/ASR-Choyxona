import hmac
import json
import secrets
import uuid
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.exceptions import (
    BadRequestException,
    NotFoundException,
    TooManyRequestsException,
    UnauthorizedException,
)
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_jwt_token,
    generate_otp_code,
    hash_otp_code,
    normalize_uz_phone,
    verify_telegram_init_data,
)
from app.models.enums import UserRole
from app.models.user import User
from app.repositories.user_repository import UserRepository, pick_higher_role
from app.schemas.auth import OtpRequestResponse, TokenResponse, UserRead
from app.services.audit_service import AuditService
from app.services.otp_provider import build_otp_provider

OTP_REDIS_PREFIX = "auth:otp:"
TG_OTP_LINK_PREFIX = "auth:tg_otp_link:"
REFRESH_REDIS_PREFIX = "auth:refresh:"
OTP_RL_PHONE_PREFIX = "auth:otp:rl:phone:"
OTP_RL_IP_PREFIX = "auth:otp:rl:ip:"


@dataclass(frozen=True)
class IssuedAuthSession:
    """Access token response paired with refresh cookie value."""

    token_response: TokenResponse
    refresh_token: str


class AuthService:
    """Authentication, OTP verification, token rotation, account merge, and RBAC."""

    def __init__(
        self,
        *,
        session: AsyncSession,
        redis: Any,
        settings: Settings,
    ) -> None:
        self.session = session
        self.redis = redis
        self.settings = settings
        self.users = UserRepository(session)
        self.audit = AuditService(session)

    async def _issue_tokens(
        self,
        user: User,
        *,
        family: str | None = None,
    ) -> IssuedAuthSession:
        if not user.is_active:
            raise UnauthorizedException(
                code="USER_INACTIVE",
                message="Foydalanuvchi hisobi faolsizlantirilgan.",
            )

        token_family = family or uuid.uuid4().hex
        jti = uuid.uuid4().hex
        refresh_ttl = self.settings.refresh_token_expire_days * 86400

        await self.redis.set(
            f"{REFRESH_REDIS_PREFIX}{jti}",
            json.dumps({"user_id": user.id, "family": token_family}),
            ex=refresh_ttl,
        )

        access_token = create_access_token(
            user_id=user.id,
            role=user.role,
            settings=self.settings,
        )
        refresh_token = create_refresh_token(
            user_id=user.id,
            jti=jti,
            family=token_family,
            settings=self.settings,
        )
        return IssuedAuthSession(
            token_response=TokenResponse(
                access_token=access_token,
                expires_in=self.settings.access_token_expire_minutes * 60,
                user=UserRead.model_validate(user),
            ),
            refresh_token=refresh_token,
        )

    async def authenticate_tma(
        self,
        *,
        init_data: str,
        raw_phone: str | None = None,
    ) -> IssuedAuthSession:
        tg_user = verify_telegram_init_data(
            init_data,
            bot_token=self.settings.telegram_bot_token,
            max_age_seconds=self.settings.telegram_init_data_ttl_seconds,
        )
        normalized_phone = normalize_uz_phone(raw_phone) if raw_phone else None

        is_configured_owner = (
            self.settings.telegram_owner_id is not None
            and tg_user.telegram_id == self.settings.telegram_owner_id
        )

        user_by_tg = await self.users.get_by_telegram_id(tg_user.telegram_id)
        user_by_phone = (
            await self.users.get_by_phone(normalized_phone)
            if normalized_phone is not None
            else None
        )

        user: User
        if user_by_tg is not None and user_by_phone is not None:
            if user_by_tg.id != user_by_phone.id:
                user = await self.users.merge_users(primary=user_by_phone, duplicate=user_by_tg)
            else:
                user = user_by_tg
        elif user_by_tg is not None:
            user = user_by_tg
        elif user_by_phone is not None:
            user = user_by_phone
            user.telegram_id = tg_user.telegram_id
        else:
            user = User(
                telegram_id=tg_user.telegram_id,
                phone=normalized_phone,
                phone_verified=False,
                full_name=tg_user.full_name,
                language=tg_user.language,
                role=UserRole.OWNER if is_configured_owner else UserRole.CLIENT,
            )
            await self.users.add_user(user)

        user.full_name = tg_user.full_name
        user.language = tg_user.language
        if normalized_phone is not None and not user.phone:
            user.phone = normalized_phone
        if is_configured_owner:
            user.role = pick_higher_role(user.role, UserRole.OWNER)

        await self.session.flush()
        return await self._issue_tokens(user)

    async def _increment_rate_limit(self, key: str, limit: int, window_seconds: int) -> None:
        count = int(await self.redis.incr(key))
        if count == 1:
            await self.redis.expire(key, window_seconds)
        if count > limit:
            raise TooManyRequestsException(
                code="OTP_RATE_LIMITED",
                message="OTP so'rovlari limiti oshdi. Biroz kutib qayta urinib ko'ring.",
                details={"retry_after_seconds": window_seconds},
            )

    async def request_otp(
        self,
        *,
        raw_phone: str,
        channel: Literal["telegram", "sms"],
        client_ip: str,
    ) -> OtpRequestResponse:
        phone = normalize_uz_phone(raw_phone)
        await self._increment_rate_limit(
            f"{OTP_RL_IP_PREFIX}{client_ip}",
            self.settings.otp_rate_limit_ip_max,
            self.settings.otp_rate_limit_window_seconds,
        )
        await self._increment_rate_limit(
            f"{OTP_RL_PHONE_PREFIX}{phone}",
            self.settings.otp_rate_limit_phone_max,
            self.settings.otp_rate_limit_window_seconds,
        )

        code = generate_otp_code()
        code_hash = hash_otp_code(phone, code, self.settings.secret_key)
        otp_payload = json.dumps(
            {
                "code_hash": code_hash,
                "attempts": 0,
                "channel": channel,
            }
        )
        await self.redis.set(
            f"{OTP_REDIS_PREFIX}{phone}",
            otp_payload,
            ex=self.settings.otp_ttl_seconds,
        )

        link_token: str | None = None
        if channel == "telegram":
            link_token = secrets.token_urlsafe(16)
            await self.redis.set(
                f"{TG_OTP_LINK_PREFIX}{link_token}",
                json.dumps({"phone": phone, "code": code}),
                ex=self.settings.otp_ttl_seconds,
            )

        provider = build_otp_provider(
            channel=channel,
            settings=self.settings,
            redis=self.redis,
        )
        dispatch = await provider.send_otp(
            phone=phone,
            code=code,
            link_token=link_token,
        )

        message = (
            "Telegram botga o'tib raqamingizni ulashing, kod bot orqali yuboriladi."
            if dispatch.channel == "telegram"
            else "Tasdiqlash kodi SMS orqali yuborildi."
        )
        return OtpRequestResponse(
            channel=dispatch.channel,
            expires_in_seconds=self.settings.otp_ttl_seconds,
            deep_link=dispatch.deep_link,
            message=message,
        )

    async def _verify_otp_code(self, *, phone: str, code: str) -> None:
        redis_key = f"{OTP_REDIS_PREFIX}{phone}"
        raw_record = await self.redis.get(redis_key)
        if raw_record is None:
            raise BadRequestException(
                code="OTP_EXPIRED_OR_NOT_FOUND",
                message="Tasdiqlash kodi muddati tugagan yoki topilmadi.",
            )
        if isinstance(raw_record, bytes):
            raw_record = raw_record.decode("utf-8")
        record: dict[str, Any] = json.loads(raw_record)

        attempts = int(record.get("attempts", 0))
        if attempts >= self.settings.otp_max_attempts:
            await self.redis.delete(redis_key)
            raise TooManyRequestsException(
                code="OTP_ATTEMPTS_EXCEEDED",
                message="Kod kiritish urinishlari limiti tugadi. Yangi kod so'rang.",
            )

        expected_hash = str(record["code_hash"])
        actual_hash = hash_otp_code(phone, code, self.settings.secret_key)
        if not hmac.compare_digest(expected_hash, actual_hash):
            new_attempts = attempts + 1
            if new_attempts >= self.settings.otp_max_attempts:
                await self.redis.delete(redis_key)
                raise TooManyRequestsException(
                    code="OTP_ATTEMPTS_EXCEEDED",
                    message="Kod kiritish urinishlari limiti tugadi. Yangi kod so'rang.",
                )
            record["attempts"] = new_attempts
            remaining_ttl = int(await self.redis.ttl(redis_key))
            ttl_to_use = remaining_ttl if remaining_ttl > 0 else self.settings.otp_ttl_seconds
            await self.redis.set(redis_key, json.dumps(record), ex=ttl_to_use)
            raise BadRequestException(
                code="INVALID_OTP",
                message="Tasdiqlash kodi noto'g'ri.",
                details={"attempts_remaining": self.settings.otp_max_attempts - new_attempts},
            )

        await self.redis.delete(redis_key)

    async def verify_otp(
        self,
        *,
        raw_phone: str,
        code: str,
        full_name: str | None = None,
        authenticated_user: User | None = None,
    ) -> IssuedAuthSession:
        phone = normalize_uz_phone(raw_phone)
        await self._verify_otp_code(phone=phone, code=code)

        existing_by_phone = await self.users.get_by_phone(phone)
        user: User
        if authenticated_user is not None:
            if existing_by_phone is not None and existing_by_phone.id != authenticated_user.id:
                user = await self.users.merge_users(
                    primary=existing_by_phone,
                    duplicate=authenticated_user,
                )
            else:
                user = authenticated_user
                user.phone = phone
            user.phone_verified = True
        elif existing_by_phone is not None:
            user = existing_by_phone
            user.phone_verified = True
            if full_name and full_name.strip() and user.full_name == "Mehmon":
                user.full_name = full_name.strip()
        else:
            user = User(
                phone=phone,
                phone_verified=True,
                full_name=(full_name or "").strip() or "Mehmon",
                language="uz",
                role=UserRole.CLIENT,
            )
            await self.users.add_user(user)

        await self.session.flush()
        return await self._issue_tokens(user)

    async def refresh_session(self, *, refresh_token: str | None) -> IssuedAuthSession:
        if not refresh_token:
            raise UnauthorizedException(
                code="MISSING_REFRESH_TOKEN",
                message="Refresh token topilmadi.",
            )
        payload = decode_jwt_token(
            refresh_token,
            expected_type="refresh",
            settings=self.settings,
        )
        jti = str(payload.get("jti") or "")
        user_id = int(payload["sub"])
        family = str(payload.get("family") or "")
        redis_key = f"{REFRESH_REDIS_PREFIX}{jti}"

        stored = await self.redis.get(redis_key)
        if stored is None:
            raise UnauthorizedException(
                code="REFRESH_TOKEN_REVOKED",
                message="Refresh token bekor qilingan yoki allaqachon ishlatilgan.",
            )

        # Rotate token: invalidate old JTI immediately before issuing new pair
        await self.redis.delete(redis_key)

        user = await self.users.get_by_id(user_id)
        if user is None:
            raise UnauthorizedException(
                code="USER_NOT_FOUND",
                message="Foydalanuvchi topilmadi.",
            )
        return await self._issue_tokens(user, family=family)

    async def logout(self, *, refresh_token: str | None) -> None:
        if not refresh_token:
            return
        try:
            payload = decode_jwt_token(
                refresh_token,
                expected_type="refresh",
                settings=self.settings,
            )
        except UnauthorizedException:
            return
        jti = payload.get("jti")
        if jti:
            await self.redis.delete(f"{REFRESH_REDIS_PREFIX}{jti}")

    async def update_user_role(
        self,
        *,
        target_user_id: int,
        new_role: UserRole,
        actor: User,
        ip_address: str | None = None,
    ) -> User:
        target = await self.users.get_by_id(target_user_id)
        if target is None:
            raise NotFoundException(
                code="USER_NOT_FOUND",
                message="Foydalanuvchi topilmadi.",
            )
        old_role = target.role
        target.role = new_role
        await self.session.flush()

        await self.audit.log_action(
            actor_user_id=actor.id,
            action="user.role_updated",
            entity_type="user",
            entity_id=target.id,
            old_values={"role": old_role.value},
            new_values={"role": new_role.value},
            ip_address=ip_address,
        )
        return target
