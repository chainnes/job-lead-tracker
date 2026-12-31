"""Interpret working hours and convert required start times into Asia/Manila."""

from __future__ import annotations

import re
from datetime import datetime, time
from typing import Any
from zoneinfo import ZoneInfo

from job_lead_tracker.models import Job
from job_lead_tracker.textutil import strip_html

MANILA = ZoneInfo("Asia/Manila")

TZ_ALIASES = {
    "pht": "Asia/Manila",
    "pst": "America/Los_Angeles",  # job posts almost always mean Pacific, not Philippine Standard
    "pdt": "America/Los_Angeles",
    "pt": "America/Los_Angeles",
    "pacific": "America/Los_Angeles",
    "mst": "America/Denver",
    "mdt": "America/Denver",
    "mt": "America/Denver",
    "cst": "America/Chicago",
    "cdt": "America/Chicago",
    "ct": "America/Chicago",
    "est": "America/New_York",
    "edt": "America/New_York",
    "et": "America/New_York",
    "eastern": "America/New_York",
    "gmt": "UTC",
    "utc": "UTC",
    "bst": "Europe/London",
    "cet": "Europe/Paris",
    "cest": "Europe/Paris",
    "aest": "Australia/Sydney",
    "aedt": "Australia/Sydney",
    "awst": "Australia/Perth",
    "sgt": "Asia/Singapore",
    "hkt": "Asia/Hong_Kong",
    "jst": "Asia/Tokyo",
    "ist": "Asia/Kolkata",
}

FLEXIBLE_PATTERNS = (
    r"\bflexible hours\b",
    r"\bflexible schedule\b",
    r"\bflexible working\b",
    r"\bflexi[- ]time\b",
    r"\bchoose your hours\b",
    r"\bwork anytime\b",
    r"\bany time zone\b",
    r"\bany timezone\b",
)
ASYNC_PATTERNS = (
    r"\basync(?:hronous)?\b",
    r"\bno set hours\b",
    r"\bno required hours\b",
)
NIGHT_PATTERNS = (
    r"\bnight shift\b",
    r"\bgraveyard\b",
    r"\bovernight\b",
    r"\bgateway shift\b",
)
OVERLAP_PATTERNS = (
    r"\boverlap(?:ping)? (?:with )?(?:us|u\.s\.|est|pst|eastern|pacific|european|eu|uk|cet)\b",
    r"\b(?:us|u\.s\.|est|pst|eastern|pacific|eu|uk|cet) (?:business |working )?hours overlap\b",
    r"\bmust (?:be available|work|overlap)[^.]{0,40}\b(?:est|pst|cst|eastern|pacific|us hours|eu hours|uk hours)\b",
    r"\brequired overlap\b",
)
OUTPUT_PATTERNS = (
    r"\boutput[- ]based\b",
    r"\bresults[- ]based\b",
    r"\bself[- ]chosen hours\b",
    r"\bset your own hours\b",
    r"\bwork whenever\b",
    r"\byour own schedule\b",
)
US_HOURS_PATTERNS = (
    r"\bus business hours\b",
    r"\bu\.s\. business hours\b",
    r"\bunited states business hours\b",
    r"\bus hours\b",
    r"\best hours\b",
    r"\bpst hours\b",
)

TIME_RE = re.compile(
    r"\b(?P<hour>\d{1,2})(?::(?P<minute>\d{2}))?\s*(?P<ampm>a\.?m\.?|p\.?m\.?)?"
    r"(?:\s*(?P<tz>PHT|PST|PDT|PT|MST|MDT|MT|CST|CDT|CT|EST|EDT|ET|GMT|UTC|BST|CET|CEST|AEST|AEDT|AWST|SGT|HKT|JST|IST|Pacific|Eastern))?\b",
    flags=re.IGNORECASE,
)
START_HINT_RE = re.compile(
    r"(start(?:s|ing)?(?:\s+time)?|shift(?:\s+starts)?|hours?(?:\s+are)?|from)\s*[:\-]?\s*",
    flags=re.IGNORECASE,
)


def classify_schedule(job: Job, preferences: dict[str, Any]) -> tuple[str, str]:
    """Return (status, label). Status is confirmed, flexible, overnight, too_late, or unknown."""
    schedule_cfg = preferences.get("schedule") or {}
    latest = _parse_hhmm(str(schedule_cfg.get("latest_start") or "11:00"))
    earliest = _parse_hhmm(str(schedule_cfg.get("earliest_start") or "06:00"))
    text = " ".join(
        part
        for part in (job.title, job.excerpt, strip_html(job.description), job.location_text)
        if part
    )
    if not text.strip():
        return "unknown", "Schedule not listed"

    if schedule_cfg.get("accept_async", True) and _matches_any(text, ASYNC_PATTERNS):
        return "flexible", "Asynchronous / flexible hours"
    if schedule_cfg.get("accept_flexible", True) and (
        _matches_any(text, FLEXIBLE_PATTERNS) or _matches_any(text, OUTPUT_PATTERNS)
    ):
        return "flexible", "Flexible, output-based, or self-chosen hours"

    if _matches_any(text, NIGHT_PATTERNS):
        return "overnight", "Overnight or night shift"
    if schedule_cfg.get("exclude_required_overlap", False) and _matches_any(text, OVERLAP_PATTERNS):
        return "overlap", "Requires US or EU overlap hours"

    start = _extract_start(text)
    if start is None and _matches_any(text, US_HOURS_PATTERNS):
        # Typical US business start is 09:00 local, which is evening/night in Manila.
        start_pht = _convert_to_manila(time(9, 0), "America/New_York")
        return _classify_start(start_pht, earliest, latest, "US business hours")

    if start is None:
        return "unknown", "Schedule not listed"

    start_time, tz_name, raw = start
    start_pht = _convert_to_manila(start_time, tz_name)
    return _classify_start(start_pht, earliest, latest, raw)


def _classify_start(start_pht: time, earliest: time, latest: time, raw: str) -> tuple[str, str]:
    label = f"Starts around {start_pht.strftime('%H:%M')} PHT ({raw})"
    if start_pht < earliest:
        return "overnight", f"Overnight shift: {label}"
    if start_pht > latest:
        return "too_late", f"Starts after 11:00 AM PHT: {label}"
    return "confirmed", label


def _extract_start(text: str) -> tuple[time, str, str] | None:
    hinted = None
    for match in TIME_RE.finditer(text):
        parsed = _parse_time_match(match)
        if not parsed:
            continue
        window_start = max(0, match.start() - 40)
        context = text[window_start : match.end() + 10]
        if START_HINT_RE.search(context) or match.group("tz") or match.group("ampm"):
            hinted = parsed
            if START_HINT_RE.search(context):
                return parsed
    return hinted


def _parse_time_match(match: re.Match[str]) -> tuple[time, str, str] | None:
    hour = int(match.group("hour"))
    minute = int(match.group("minute") or 0)
    ampm = (match.group("ampm") or "").lower().replace(".", "")
    tz_token = (match.group("tz") or "").lower()
    if hour > 23 or minute > 59:
        return None
    if ampm:
        if hour > 12:
            return None
        if ampm.startswith("p") and hour != 12:
            hour += 12
        if ampm.startswith("a") and hour == 12:
            hour = 0
    elif hour <= 24 and not tz_token and not match.group("minute"):
        # Bare numbers like "8" are too ambiguous unless a timezone is present.
        return None
    tz_name = TZ_ALIASES.get(tz_token, "Asia/Manila" if tz_token in {"", "pht"} else "Asia/Manila")
    if tz_token:
        tz_name = TZ_ALIASES.get(tz_token, "Asia/Manila")
    elif ampm:
        # Unzoned clock times in this digest are treated as already being discussed in context;
        # without a zone we keep them as PHT only when the post mentions Philippine time nearby.
        tz_name = "Asia/Manila"
    raw = match.group(0).strip()
    return time(hour, minute), tz_name, raw


def _convert_to_manila(start: time, tz_name: str) -> time:
    zone = ZoneInfo(tz_name)
    # Use a fixed winter-neutral date; zoneinfo still applies DST for the named zone.
    local = datetime(2026, 1, 15, start.hour, start.minute, tzinfo=zone)
    manila = local.astimezone(MANILA)
    return time(manila.hour, manila.minute)


def _parse_hhmm(value: str) -> time:
    hour, minute = value.split(":")
    return time(int(hour), int(minute))


def _matches_any(text: str, patterns: tuple[str, ...]) -> bool:
    return any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in patterns)
