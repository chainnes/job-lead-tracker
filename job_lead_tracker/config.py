"""Load preferences.yaml and environment settings."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = ROOT / "config" / "preferences.yaml"


def load_dotenv(path: Path | None = None) -> None:
    """Load KEY=VALUE pairs from a local .env file if present. Does not override existing env."""
    env_path = path or (ROOT / ".env")
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip("'").strip('"')
        os.environ.setdefault(key, value)


def load_preferences(path: Path | None = None) -> dict[str, Any]:
    config_path = path or DEFAULT_CONFIG
    with config_path.open(encoding="utf-8") as handle:
        data = yaml.safe_load(handle) or {}
    if not isinstance(data, dict):
        raise ValueError(f"Preferences file {config_path} must contain a mapping.")
    return data


def env_flag(name: str, default: bool = False) -> bool:
    raw = os.environ.get(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


@dataclass
class RuntimeSettings:
    gmail_address: str
    gmail_app_password: str
    digest_to: str
    email_provider: str
    resend_api_key: str
    resend_from: str
    himalayas_api_key: str
    gemini_api_key: str
    groq_api_key: str
    allow_paid_llm: bool

    @property
    def gmail_ready(self) -> bool:
        return bool(self.gmail_address and self.gmail_app_password)

    @property
    def resend_ready(self) -> bool:
        return bool(self.resend_api_key)

    @property
    def can_send(self) -> bool:
        if self.email_provider == "resend":
            return self.resend_ready and bool(self.digest_to)
        return self.gmail_ready and bool(self.digest_to)


def load_runtime_settings() -> RuntimeSettings:
    load_dotenv()
    gmail_address = os.environ.get("GMAIL_ADDRESS", "").strip()
    digest_to = os.environ.get("DIGEST_TO", "").strip() or "charlenecordero28@gmail.com"
    provider = os.environ.get("EMAIL_PROVIDER", "").strip().lower()
    resend_key = os.environ.get("RESEND_API_KEY", "").strip()
    if provider not in {"gmail", "resend"}:
        # Resend is the primary sender. Gmail SMTP is only a fallback.
        gmail_ok = bool(gmail_address and os.environ.get("GMAIL_APP_PASSWORD", "").strip())
        provider = "gmail" if (gmail_ok and not resend_key) else "resend"
    return RuntimeSettings(
        gmail_address=gmail_address,
        gmail_app_password=os.environ.get("GMAIL_APP_PASSWORD", "").strip(),
        digest_to=digest_to,
        email_provider=provider,
        resend_api_key=resend_key,
        resend_from=os.environ.get("RESEND_FROM", "").strip(),
        himalayas_api_key=os.environ.get("HIMALAYAS_API_KEY", "").strip(),
        gemini_api_key=os.environ.get("GEMINI_API_KEY", "").strip(),
        groq_api_key=os.environ.get("GROQ_API_KEY", "").strip(),
        allow_paid_llm=env_flag("LLM_ALLOW_PAID", False),
    )
