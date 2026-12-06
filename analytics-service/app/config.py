"""Settings come only from environment variables, validated at startup (fail fast on a bad config)."""

from __future__ import annotations

import os
from pathlib import Path

from pydantic import BaseModel, Field, SecretStr, ValidationError


class Settings(BaseModel):
    api_key: SecretStr = Field(min_length=32)
    max_tasks: int = Field(default=50_000, ge=1, le=500_000)
    max_body_bytes: int = Field(default=20_000_000, ge=1_000)
    log_level: str = "INFO"


def _read_dotenv(path: Path) -> dict[str, str]:
    """Minimal .env reader for local development (KEY=VALUE lines). Real environments set variables directly."""
    if not path.is_file():
        return {}
    values = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            values[key.strip()] = value.strip()
    return values


def load_settings() -> Settings:
    env = {**_read_dotenv(Path(__file__).resolve().parent.parent / ".env"), **os.environ}
    try:
        return Settings(
            api_key=env.get("ANALYTICS_API_KEY", ""),
            max_tasks=env.get("ANALYTICS_MAX_TASKS", 50_000),
            log_level=env.get("LOG_LEVEL", "INFO"),
        )
    except ValidationError as exc:
        fields = ", ".join(str(e["loc"][0]) for e in exc.errors())
        raise RuntimeError(f"Invalid analytics-service configuration: {fields} (see .env.example)") from None
