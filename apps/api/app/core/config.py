from functools import lru_cache
from typing import Any, Literal

from pydantic import Field, computed_field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../../.env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "ASR Choyxonasi API"
    app_version: str = "0.1.0"
    app_env: Literal["development", "staging", "production", "test"] = "development"
    app_debug: bool = False
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    app_timezone: str = "Asia/Tashkent"

    api_v1_prefix: str = "/api/v1"
    secret_key: str = Field(
        default="dev-only-insecure-secret-key-change-before-production",
        min_length=16,
    )
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 15
    refresh_token_expire_days: int = 30

    # PostgreSQL 16 (async SQLAlchemy)
    database_url: str = (
        "postgresql+asyncpg://asr_user:asr_dev_password_change_me@localhost:5432/asr_choyxonasi"
    )

    # Redis & Rate Limit
    redis_url: str = "redis://localhost:6379/0"
    rate_limit_storage_uri: str = "redis://localhost:6379/1"
    rate_limit_default: str = "120/minute"
    rate_limit_enabled: bool = True

    # CORS
    cors_origins: list[str] = Field(
        default_factory=lambda: ["http://localhost:3000", "http://127.0.0.1:3000"]
    )

    # S3 / MinIO (dev) / Cloudflare R2 (prod)
    s3_endpoint_url: str = "http://localhost:9000"
    s3_public_endpoint_url: str = ""
    s3_access_key: str = "asr_minio_admin"
    s3_secret_key: str = "asr_minio_password_change_me"
    s3_bucket_name: str = "asr-media"
    s3_region: str = "us-east-1"

    # Telegram Bot / Mini App
    telegram_bot_token: str = ""
    telegram_bot_username: str = ""
    telegram_webhook_secret: str = ""
    telegram_webhook_url: str = ""
    telegram_owner_id: int | None = None
    telegram_staff_chat_id: int | None = None
    telegram_kitchen_chat_id: int | None = None
    telegram_webapp_url: str = "http://localhost:3000/uz/tma"
    telegram_init_data_ttl_seconds: int = 86400

    # Auth / Refresh Cookie & OTP / SMS Adapter
    refresh_cookie_name: str = "asr_refresh_token"
    refresh_cookie_secure: bool = False
    otp_ttl_seconds: int = 300
    otp_max_attempts: int = 5
    otp_rate_limit_phone_max: int = 3
    otp_rate_limit_ip_max: int = 10
    otp_rate_limit_window_seconds: int = 300
    qr_session_ttl_hours: int = 6
    qr_scan_rate_limit_max: int = 20
    waiter_call_cooldown_seconds: int = 60
    sms_provider: Literal["none", "eskiz"] = "none"
    eskiz_base_url: str = "https://notify.eskiz.uz/api"
    eskiz_email: str = ""
    eskiz_password: str = ""
    eskiz_sender_id: str = "4546"

    @field_validator(
        "telegram_owner_id",
        "telegram_staff_chat_id",
        "telegram_kitchen_chat_id",
        mode="before",
    )
    @classmethod
    def _empty_str_to_none(cls, value: Any) -> Any:
        if value == "":
            return None
        return value

    # Monitoring & Analytics
    sentry_dsn: str = ""
    analytics_enabled: bool = False

    @computed_field  # type: ignore[prop-decorator]
    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
