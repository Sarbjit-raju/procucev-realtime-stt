from functools import lru_cache

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_name: str = "Procucev Real-time STT"
    database_url: str = "postgresql+asyncpg://stt:stt@localhost:5433/stt"

    whisper_model: str = "small"
    whisper_device: str = "cpu"
    whisper_compute_type: str = "int8"
    # None = auto-detect (best for code-mixed Hindi/English). Set to "hi" to force Devanagari output.
    whisper_language: str | None = None

    cors_origins: str = "*"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator("whisper_language", mode="before")
    @classmethod
    def _normalize_language(cls, value: object) -> object:
        if isinstance(value, str) and value.strip().lower() in {"", "auto", "none", "null"}:
            return None
        return value

    @property
    def cors_origin_list(self) -> list[str]:
        items = [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        return items or ["*"]

    @property
    def sqlalchemy_url(self) -> str:
        """Render/Heroku hand out postgres:// URLs; asyncpg needs an explicit driver."""
        url = self.database_url
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql://", 1)
        if url.startswith("postgresql://"):
            url = url.replace("postgresql://", "postgresql+asyncpg://", 1)
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
