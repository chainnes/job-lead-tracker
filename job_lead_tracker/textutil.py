"""Text helpers: HTML stripping, phrase matching, and salary parsing."""

from __future__ import annotations

import html
import re
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime

TAG_RE = re.compile(r"<[^>]+>")
WHITESPACE_RE = re.compile(r"\s+")
NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")

CURRENCY_SYMBOLS = {
    "$": "USD",
    "us$": "USD",
    "usd": "USD",
    "a$": "AUD",
    "aud": "AUD",
    "€": "EUR",
    "eur": "EUR",
    "£": "GBP",
    "gbp": "GBP",
    "₱": "PHP",
    "php": "PHP",
    "cad": "CAD",
    "c$": "CAD",
    "sgd": "SGD",
    "nzd": "NZD",
}


def strip_html(value: str | None) -> str:
    if not value:
        return ""
    text = html.unescape(value)
    text = TAG_RE.sub(" ", text)
    return WHITESPACE_RE.sub(" ", text).strip()


def normalize_space(value: str | None) -> str:
    if not value:
        return ""
    return WHITESPACE_RE.sub(" ", html.unescape(value)).strip()


def slug_key(value: str) -> str:
    return NON_ALNUM_RE.sub(" ", value.lower()).strip()


def contains_phrase(text: str, phrase: str) -> bool:
    """Case-insensitive whole-word/phrase match."""
    haystack = f" {slug_key(text)} "
    needle = f" {slug_key(phrase)} "
    if needle.strip() == "":
        return False
    return needle in haystack


def parse_datetime(value: object) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value
    if isinstance(value, (int, float)):
        timestamp = float(value)
        if timestamp > 10_000_000_000:
            timestamp /= 1000.0
        try:
            return datetime.fromtimestamp(timestamp, tz=UTC)
        except (OverflowError, OSError, ValueError):
            return None
    text = str(value).strip()
    if not text:
        return None
    if text.isdigit():
        return parse_datetime(int(text))
    try:
        parsed = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=UTC)
        return parsed
    except ValueError:
        pass
    try:
        parsed = parsedate_to_datetime(text)
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=UTC)
        return parsed
    except (TypeError, ValueError, IndexError):
        return None


def parse_salary_text(text: str | None) -> tuple[float | None, float | None, str | None]:
    """Best-effort parse of free-text salaries such as '$75k - $95k'."""
    if not text:
        return None, None, None
    raw = text.strip()
    lowered = raw.lower()
    currency = None
    for token, code in CURRENCY_SYMBOLS.items():
        if token in lowered or token in raw:
            currency = code
            break
    numbers: list[float] = []
    for match in re.finditer(r"(\d+(?:[.,]\d+)?)\s*([kKmM])?", raw.replace(",", "")):
        amount = float(match.group(1))
        suffix = (match.group(2) or "").lower()
        if suffix == "k":
            amount *= 1_000
        elif suffix == "m":
            amount *= 1_000_000
        numbers.append(amount)
    if not numbers:
        return None, None, currency
    if len(numbers) == 1:
        return numbers[0], numbers[0], currency
    return min(numbers[0], numbers[1]), max(numbers[0], numbers[1]), currency


def format_salary(
    salary_min: float | None,
    salary_max: float | None,
    currency: str | None,
    period: str | None,
    salary_text: str = "",
) -> str:
    if salary_text and not salary_min and not salary_max:
        return salary_text
    if salary_min is None and salary_max is None:
        return salary_text or "Salary not listed"
    currency_label = currency or ""
    period_label = f" / {period}" if period else ""

    def fmt(amount: float) -> str:
        if amount >= 1000 and amount == int(amount):
            return f"{int(amount):,}"
        if amount == int(amount):
            return str(int(amount))
        return f"{amount:,.2f}"

    if salary_min is not None and salary_max is not None and salary_min != salary_max:
        body = f"{fmt(salary_min)}–{fmt(salary_max)}"
    else:
        amount = salary_min if salary_min is not None else salary_max
        body = fmt(amount or 0)
    prefix = f"{currency_label} " if currency_label else ""
    return f"{prefix}{body}{period_label}".strip()
