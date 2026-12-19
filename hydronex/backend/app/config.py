import os
from dataclasses import dataclass
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parents[1] / ".env", override=False)


@dataclass(frozen=True)
class Settings:
    database_url: str
    frontend_origins: tuple[str, ...]
    public_data_cache_seconds: int = 300
    public_data_stale_after_seconds: int = 3600
    public_data_max_observations: int = 2000
    historical_data_cache_seconds: int = 21600
    inquiry_retention_days: int = 90


def load_settings() -> Settings:
    database_url = os.getenv("DATABASE_URL", "sqlite:///./hydronex.db")
    origins = tuple(
        origin.strip()
        for origin in os.getenv(
            "FRONTEND_ORIGINS",
            "http://localhost:3000,http://localhost:5173,"
            "http://127.0.0.1:3000,http://127.0.0.1:5173",
        ).split(",")
        if origin.strip()
    )
    public_cache_seconds = int(os.getenv("PUBLIC_DATA_CACHE_SECONDS", "300"))
    if public_cache_seconds <= 0:
        raise ValueError("PUBLIC_DATA_CACHE_SECONDS must be greater than zero")
    public_stale_after = int(os.getenv("PUBLIC_DATA_STALE_AFTER_SECONDS", "3600"))
    if public_stale_after <= 0:
        raise ValueError("PUBLIC_DATA_STALE_AFTER_SECONDS must be greater than zero")
    public_max_observations = int(os.getenv("PUBLIC_MONITORING_MAX_OBSERVATIONS", "2000"))
    if public_max_observations <= 0:
        raise ValueError("PUBLIC_MONITORING_MAX_OBSERVATIONS must be greater than zero")
    historical_cache_seconds = int(os.getenv("HISTORICAL_DATA_CACHE_SECONDS", "21600"))
    if historical_cache_seconds <= 0:
        raise ValueError("HISTORICAL_DATA_CACHE_SECONDS must be greater than zero")
    inquiry_retention_days = int(os.getenv("INQUIRY_RETENTION_DAYS", "90"))
    if inquiry_retention_days <= 0:
        raise ValueError("INQUIRY_RETENTION_DAYS must be greater than zero")
    return Settings(
        database_url=database_url,
        frontend_origins=origins,
        public_data_cache_seconds=public_cache_seconds,
        public_data_stale_after_seconds=public_stale_after,
        public_data_max_observations=public_max_observations,
        historical_data_cache_seconds=historical_cache_seconds,
        inquiry_retention_days=inquiry_retention_days,
    )
