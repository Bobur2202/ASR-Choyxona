from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.database import get_db
from app.dependencies.auth import (
    get_app_settings,
    get_current_user,
    require_verified_phone,
)
from app.models.user import User
from app.schemas.auth import (
    OtpRequestPayload,
    OtpRequestResponse,
    OtpVerifyRequest,
    PhoneLinkRequest,
    TmaAuthRequest,
    TokenResponse,
    UserRead,
)
from app.schemas.common import ErrorResponse
from app.services.auth_service import AuthService

router = APIRouter(prefix="/auth", tags=["Auth"])


def _set_refresh_cookie(response: Response, refresh_token: str, settings: Settings) -> None:
    response.set_cookie(
        key=settings.refresh_cookie_name,
        value=refresh_token,
        httponly=True,
        secure=settings.refresh_cookie_secure or settings.is_production,
        samesite="lax",
        max_age=settings.refresh_token_expire_days * 86400,
        path="/api/v1/auth",
    )


def _clear_refresh_cookie(response: Response, settings: Settings) -> None:
    response.delete_cookie(
        key=settings.refresh_cookie_name,
        path="/api/v1/auth",
    )


def _get_auth_service(request: Request, db: AsyncSession) -> tuple[AuthService, Settings]:
    settings = get_app_settings(request)
    service = AuthService(
        session=db,
        redis=request.app.state.redis,
        settings=settings,
    )
    return service, settings


@router.post(
    "/tma",
    response_model=TokenResponse,
    responses={401: {"model": ErrorResponse}},
    summary="Telegram Mini-App initData orqali kirish",
)
async def login_via_tma(
    payload: TmaAuthRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    service, settings = _get_auth_service(request, db)
    issued = await service.authenticate_tma(
        init_data=payload.init_data,
        raw_phone=payload.phone,
    )
    _set_refresh_cookie(response, issued.refresh_token, settings)
    return issued.token_response


@router.post(
    "/otp/request",
    response_model=OtpRequestResponse,
    responses={400: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
    summary="Veb login uchun telefon raqamiga OTP so'rash",
)
async def request_otp(
    payload: OtpRequestPayload,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> OtpRequestResponse:
    service, _ = _get_auth_service(request, db)
    client_ip = request.client.host if request.client else "unknown"
    return await service.request_otp(
        raw_phone=payload.phone,
        channel=payload.channel,
        client_ip=client_ip,
    )


@router.post(
    "/otp/verify",
    response_model=TokenResponse,
    responses={400: {"model": ErrorResponse}, 429: {"model": ErrorResponse}},
    summary="OTP kodini tasdiqlash va JWT olish",
)
async def verify_otp(
    payload: OtpVerifyRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    service, settings = _get_auth_service(request, db)
    issued = await service.verify_otp(
        raw_phone=payload.phone,
        code=payload.code,
        full_name=payload.full_name,
    )
    _set_refresh_cookie(response, issued.refresh_token, settings)
    return issued.token_response


@router.post(
    "/phone/link",
    response_model=TokenResponse,
    responses={
        400: {"model": ErrorResponse},
        401: {"model": ErrorResponse},
        429: {"model": ErrorResponse},
    },
    summary="Mini-App foydalanuvchisi telefon raqamini tasdiqlab birlashtirish",
)
async def link_verified_phone(
    payload: PhoneLinkRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    service, settings = _get_auth_service(request, db)
    issued = await service.verify_otp(
        raw_phone=payload.phone,
        code=payload.code,
        authenticated_user=current_user,
    )
    _set_refresh_cookie(response, issued.refresh_token, settings)
    return issued.token_response


@router.post(
    "/refresh",
    response_model=TokenResponse,
    responses={401: {"model": ErrorResponse}},
    summary="httpOnly refresh cookie orqali tokenni yangilash (rotation)",
)
async def refresh_access_token(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    service, settings = _get_auth_service(request, db)
    refresh_cookie = request.cookies.get(settings.refresh_cookie_name)
    issued = await service.refresh_session(refresh_token=refresh_cookie)
    _set_refresh_cookie(response, issued.refresh_token, settings)
    return issued.token_response


@router.post(
    "/logout",
    summary="Sessiyani tugatish va refresh cookie ni tozalash",
)
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    service, settings = _get_auth_service(request, db)
    refresh_cookie = request.cookies.get(settings.refresh_cookie_name)
    await service.logout(refresh_token=refresh_cookie)
    _clear_refresh_cookie(response, settings)
    return {"ok": True}


@router.get(
    "/me",
    response_model=UserRead,
    responses={401: {"model": ErrorResponse}},
    summary="Joriy foydalanuvchi profili",
)
async def get_me(current_user: User = Depends(get_current_user)) -> UserRead:
    return UserRead.model_validate(current_user)


@router.get(
    "/booking-eligibility",
    responses={401: {"model": ErrorResponse}, 403: {"model": ErrorResponse}},
    summary="Bron qilish uchun telefon tasdiqlanganligini tekshirish",
)
async def check_booking_eligibility(
    verified_user: User = Depends(require_verified_phone),
) -> dict[str, object]:
    return {
        "eligible": True,
        "user_id": verified_user.id,
        "phone": verified_user.phone,
    }
