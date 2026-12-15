import hashlib
import hmac
import json
from datetime import UTC, datetime, timedelta
from urllib.parse import urlencode

import httpx
import pytest
from app.core.config import Settings
from app.core.security import hash_otp_code
from app.models.enums import UserRole
from app.models.user import User
from app.services.auth_service import OTP_REDIS_PREFIX
from app.services.otp_provider import EskizSmsProvider
from httpx import AsyncClient
from seeds.seed import seed_database
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


def _build_init_data(
    *,
    bot_token: str,
    user_payload: dict[str, object],
    auth_date: int,
    tamper_hash: str | None = None,
) -> str:
    pairs = {
        "auth_date": str(auth_date),
        "query_id": "AAHdF6IQAAAAAN0XohDhrOrc",
        "user": json.dumps(user_payload, separators=(",", ":")),
    }
    data_check_string = "\n".join(f"{k}={v}" for k, v in sorted(pairs.items()))
    secret_key = hmac.new(b"WebAppData", bot_token.encode("utf-8"), hashlib.sha256).digest()
    valid_hash = hmac.new(
        secret_key,
        data_check_string.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    pairs["hash"] = tamper_hash or valid_hash
    return urlencode(pairs)


async def test_tma_auth_valid_owner_and_invalid_or_expired_init_data(
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    now_ts = int(datetime.now(UTC).timestamp())

    # 1) Invalid HMAC signature rejected
    bad_init_data = _build_init_data(
        bot_token=test_settings.telegram_bot_token,
        user_payload={"id": 111222333, "first_name": "Ali"},
        auth_date=now_ts,
        tamper_hash="0" * 64,
    )
    bad_resp = await client.post("/api/v1/auth/tma", json={"init_data": bad_init_data})
    assert bad_resp.status_code == 401
    assert bad_resp.json()["code"] == "INVALID_INIT_DATA_SIGNATURE"

    # 2) Expired initData (> 24 hours) rejected
    expired_ts = int((datetime.now(UTC) - timedelta(hours=25)).timestamp())
    expired_init_data = _build_init_data(
        bot_token=test_settings.telegram_bot_token,
        user_payload={"id": 111222333, "first_name": "Ali"},
        auth_date=expired_ts,
    )
    expired_resp = await client.post("/api/v1/auth/tma", json={"init_data": expired_init_data})
    assert expired_resp.status_code == 401
    assert expired_resp.json()["code"] == "EXPIRED_INIT_DATA"

    # 3) Valid owner TMA login auto-assigns OWNER and sets httpOnly refresh cookie
    owner_init_data = _build_init_data(
        bot_token=test_settings.telegram_bot_token,
        user_payload={
            "id": test_settings.telegram_owner_id,
            "first_name": "Asr",
            "last_name": "Egasi",
            "language_code": "uz",
        },
        auth_date=now_ts,
    )
    ok_resp = await client.post("/api/v1/auth/tma", json={"init_data": owner_init_data})
    assert ok_resp.status_code == 200
    data = ok_resp.json()
    assert data["token_type"] == "bearer"
    assert data["expires_in"] == 900
    assert data["user"]["role"] == "owner"
    assert data["user"]["phone_verified"] is False
    set_cookie = ok_resp.headers.get("set-cookie", "").lower()
    assert test_settings.refresh_cookie_name in set_cookie
    assert "httponly" in set_cookie


async def test_refresh_token_rotation_prevents_replay(
    client: AsyncClient,
    test_settings: Settings,
) -> None:
    now_ts = int(datetime.now(UTC).timestamp())
    init_data = _build_init_data(
        bot_token=test_settings.telegram_bot_token,
        user_payload={"id": 555666777, "first_name": "Dilshod"},
        auth_date=now_ts,
    )
    login_resp = await client.post("/api/v1/auth/tma", json={"init_data": init_data})
    assert login_resp.status_code == 200
    old_cookie = login_resp.cookies.get(test_settings.refresh_cookie_name)
    assert old_cookie is not None

    # First refresh succeeds and rotates refresh cookie
    refresh_resp = await client.post("/api/v1/auth/refresh")
    assert refresh_resp.status_code == 200
    new_cookie = refresh_resp.cookies.get(test_settings.refresh_cookie_name)
    assert new_cookie is not None
    assert new_cookie != old_cookie

    # Replaying old refresh cookie is rejected as revoked
    client.cookies.set(test_settings.refresh_cookie_name, old_cookie)
    replay_resp = await client.post("/api/v1/auth/refresh")
    assert replay_resp.status_code == 401
    assert replay_resp.json()["code"] == "REFRESH_TOKEN_REVOKED"


async def test_otp_flow_limits_and_tma_web_account_merge(
    client: AsyncClient,
    db_session: AsyncSession,
    fake_redis: object,
    test_settings: Settings,
) -> None:
    # Invalid phone format rejected
    invalid_phone_resp = await client.post(
        "/api/v1/auth/otp/request",
        json={"phone": "+1234567890", "channel": "telegram"},
    )
    assert invalid_phone_resp.status_code == 400
    assert invalid_phone_resp.json()["code"] == "INVALID_PHONE"

    # Valid +998 OTP request returns Telegram deep-link
    otp_req = await client.post(
        "/api/v1/auth/otp/request",
        json={"phone": "+998 90 123-45-67", "channel": "telegram"},
    )
    assert otp_req.status_code == 200
    req_data = otp_req.json()
    assert req_data["channel"] == "telegram"
    assert req_data["expires_in_seconds"] == 300
    assert req_data["deep_link"].startswith("https://t.me/asr_test_bot?start=otp_")

    # Inject deterministic OTP hash into Redis to test wrong attempts + verify
    phone = "+998901234567"
    await fake_redis.set(  # type: ignore[attr-defined]
        f"{OTP_REDIS_PREFIX}{phone}",
        json.dumps(
            {
                "code_hash": hash_otp_code(phone, "654321", test_settings.secret_key),
                "attempts": 0,
                "channel": "telegram",
            }
        ),
        ex=300,
    )

    # 5 wrong attempts lock out the OTP
    for i in range(4):
        bad = await client.post(
            "/api/v1/auth/otp/verify",
            json={"phone": phone, "code": "000000"},
        )
        assert bad.status_code == 400
        assert bad.json()["code"] == "INVALID_OTP"
        assert bad.json()["details"]["attempts_remaining"] == 4 - i

    fifth_bad = await client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": phone, "code": "000000"},
    )
    assert fifth_bad.status_code == 429
    assert fifth_bad.json()["code"] == "OTP_ATTEMPTS_EXCEEDED"

    # Request OTP again (count=2,3) and exceed phone limit on 4th
    r2 = await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    r3 = await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    assert r2.status_code == 200
    assert r3.status_code == 200
    r4 = await client.post("/api/v1/auth/otp/request", json={"phone": phone})
    assert r4.status_code == 429
    assert r4.json()["code"] == "OTP_RATE_LIMITED"

    # Verify OTP on web creates verified user
    await fake_redis.set(  # type: ignore[attr-defined]
        f"{OTP_REDIS_PREFIX}{phone}",
        json.dumps(
            {
                "code_hash": hash_otp_code(phone, "112233", test_settings.secret_key),
                "attempts": 0,
                "channel": "telegram",
            }
        ),
        ex=300,
    )
    web_verify = await client.post(
        "/api/v1/auth/otp/verify",
        json={"phone": phone, "code": "112233", "full_name": "Sardor Web"},
    )
    assert web_verify.status_code == 200
    web_user_id = web_verify.json()["user"]["id"]
    assert web_verify.json()["user"]["phone_verified"] is True

    # TMA user logs in without phone, then links the same verified phone -> merges into 1 user!
    now_ts = int(datetime.now(UTC).timestamp())
    tma_init = _build_init_data(
        bot_token=test_settings.telegram_bot_token,
        user_payload={"id": 888777666, "first_name": "Sardor TMA"},
        auth_date=now_ts,
    )
    tma_resp = await client.post("/api/v1/auth/tma", json={"init_data": tma_init})
    assert tma_resp.status_code == 200
    tma_token = tma_resp.json()["access_token"]
    tma_user_id = tma_resp.json()["user"]["id"]
    assert tma_user_id != web_user_id

    # Before linking phone, booking eligibility fails with 403 PHONE_VERIFICATION_REQUIRED
    elig_before = await client.get(
        "/api/v1/auth/booking-eligibility",
        headers={"Authorization": f"Bearer {tma_token}"},
    )
    assert elig_before.status_code == 403
    assert elig_before.json()["code"] == "PHONE_VERIFICATION_REQUIRED"

    await fake_redis.set(  # type: ignore[attr-defined]
        f"{OTP_REDIS_PREFIX}{phone}",
        json.dumps(
            {
                "code_hash": hash_otp_code(phone, "778899", test_settings.secret_key),
                "attempts": 0,
                "channel": "telegram",
            }
        ),
        ex=300,
    )
    link_resp = await client.post(
        "/api/v1/auth/phone/link",
        headers={"Authorization": f"Bearer {tma_token}"},
        json={"phone": phone, "code": "778899"},
    )
    assert link_resp.status_code == 200
    merged = link_resp.json()["user"]
    assert merged["id"] == web_user_id
    assert merged["telegram_id"] == 888777666
    assert merged["phone"] == phone
    assert merged["phone_verified"] is True

    # Confirm only 1 merged user row remains for that phone
    users_rows = (
        await db_session.execute(select(User).where(User.phone == phone))
    ).scalars().all()
    assert len(users_rows) == 1

    # Now booking eligibility succeeds
    merged_token = link_resp.json()["access_token"]
    elig_after = await client.get(
        "/api/v1/auth/booking-eligibility",
        headers={"Authorization": f"Bearer {merged_token}"},
    )
    assert elig_after.status_code == 200
    assert elig_after.json()["eligible"] is True


async def test_eskiz_sms_provider_adapter(
    fake_redis: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append(request.url.path)
        if request.url.path.endswith("/auth/login"):
            return httpx.Response(200, json={"data": {"token": "eskiz-jwt-123"}})
        if request.url.path.endswith("/message/sms/send"):
            assert request.headers["Authorization"] == "Bearer eskiz-jwt-123"
            return httpx.Response(200, json={"status": "waiting"})
        return httpx.Response(404)

    transport = httpx.MockTransport(handler)
    orig_async_client = httpx.AsyncClient

    def patched_client(*args: object, **kwargs: object) -> httpx.AsyncClient:
        kwargs["transport"] = transport
        return orig_async_client(*args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr(httpx, "AsyncClient", patched_client)
    settings = Settings(
        app_env="test",
        sms_provider="eskiz",
        eskiz_email="test@asr.uz",
        eskiz_password="secret",
    )
    provider = EskizSmsProvider(settings=settings, redis=fake_redis)
    result = await provider.send_otp(phone="+998901112233", code="123456")
    assert result.channel == "sms"
    assert result.delivered is True
    assert calls == ["/api/auth/login", "/api/message/sms/send"]


async def test_rbac_roles_audit_log_and_guest_mode(
    client: AsyncClient,
    db_session: AsyncSession,
    test_settings: Settings,
) -> None:
    await seed_database(db_session)
    await db_session.commit()

    # Guest mode: spaces and menu readable without auth token
    spaces_resp = await client.get("/api/v1/spaces")
    assert spaces_resp.status_code == 200
    assert len(spaces_resp.json()) == 24  # 24 active spaces

    menu_resp = await client.get("/api/v1/menu")
    assert menu_resp.status_code == 200
    assert len(menu_resp.json()) == 12  # 12 categories

    # Create owner, manager, waiter, client users via TMA
    now_ts = int(datetime.now(UTC).timestamp())
    owner_login = await client.post(
        "/api/v1/auth/tma",
        json={
            "init_data": _build_init_data(
                bot_token=test_settings.telegram_bot_token,
                user_payload={"id": test_settings.telegram_owner_id, "first_name": "Owner"},
                auth_date=now_ts,
            )
        },
    )
    owner_token = owner_login.json()["access_token"]

    client_login = await client.post(
        "/api/v1/auth/tma",
        json={
            "init_data": _build_init_data(
                bot_token=test_settings.telegram_bot_token,
                user_payload={"id": 40001, "first_name": "ClientUser"},
                auth_date=now_ts,
            )
        },
    )
    client_token = client_login.json()["access_token"]
    client_id = client_login.json()["user"]["id"]

    # Client cannot access admin or staff endpoints
    assert (
        await client.get(
            "/api/v1/admin/users",
            headers={"Authorization": f"Bearer {client_token}"},
        )
    ).status_code == 403
    assert (
        await client.get(
            "/api/v1/admin/staff/ping",
            headers={"Authorization": f"Bearer {client_token}"},
        )
    ).status_code == 403

    # Owner assigns WAITER role -> audit_log recorded with old/new role
    promote_waiter = await client.patch(
        f"/api/v1/admin/users/{client_id}/role",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={"role": UserRole.WAITER.value},
    )
    assert promote_waiter.status_code == 200
    assert promote_waiter.json()["role"] == "waiter"

    # Waiter can access staff endpoint, still blocked from admin endpoints
    assert (
        await client.get(
            "/api/v1/admin/staff/ping",
            headers={"Authorization": f"Bearer {client_token}"},
        )
    ).status_code == 200
    assert (
        await client.get(
            "/api/v1/admin/users",
            headers={"Authorization": f"Bearer {client_token}"},
        )
    ).status_code == 403

    # Owner promotes to MANAGER -> manager can update venue (writes audit_log), cannot change roles
    await client.patch(
        f"/api/v1/admin/users/{client_id}/role",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={"role": UserRole.MANAGER.value},
    )
    assert (
        await client.patch(
            f"/api/v1/admin/users/{client_id}/role",
            headers={"Authorization": f"Bearer {client_token}"},
            json={"role": UserRole.OWNER.value},
        )
    ).status_code == 403

    patch_venue = await client.patch(
        "/api/v1/admin/venue",
        headers={"Authorization": f"Bearer {client_token}"},
        json={"buffer_minutes": 15},
    )
    assert patch_venue.status_code == 200
    assert patch_venue.json()["buffer_minutes"] == 15

    logs_resp = await client.get(
        "/api/v1/admin/audit-logs",
        headers={"Authorization": f"Bearer {client_token}"},
    )
    assert logs_resp.status_code == 200
    logs = logs_resp.json()
    assert len(logs) >= 3
    venue_log = next(entry for entry in logs if entry["action"] == "venue_settings.updated")
    assert venue_log["actor_user_id"] == client_id
    assert venue_log["changes"]["old"]["buffer_minutes"] is None
    assert venue_log["changes"]["new"]["buffer_minutes"] == 15
    role_log = next(entry for entry in logs if entry["action"] == "user.role_updated")
    assert role_log["changes"]["old"]["role"] in ("client", "waiter")
