"""Decide whether a listing is remote and open to someone living in the Philippines."""

from __future__ import annotations

import re
from typing import Any

from job_lead_tracker.models import Job
from job_lead_tracker.textutil import contains_phrase, strip_html

ONSITE_PATTERNS = (
    r"\bon[- ]site\b",
    r"\bonsite\b",
    r"\bin[- ]office\b",
    r"\bin office\b",
)
HYBRID_PATTERNS = (r"\bhybrid\b",)
REMOTE_PATTERNS = (
    r"\bremote\b",
    r"\bwork from home\b",
    r"\bwork-from-home\b",
    r"\bhome[- ]based\b",
    r"\btelecommut",
    r"\bfully remote\b",
)

# Places that usually mean the applicant must live outside the Philippines.
RESTRICTED_PLACES = (
    "united states",
    "usa",
    "u.s.",
    "u.s.a",
    "us only",
    "uk only",
    "united kingdom",
    "canada only",
    "canada",
    "europe",
    "emea",
    "european union",
    "latam",
    "latin america",
    "australia only",
    "germany",
    "france",
    "netherlands",
    "singapore",
    "india",
    "brazil",
    "mexico",
    "north america",
    "oceania",
)

ACCEPT_PHRASES_DEFAULT = (
    "Philippines",
    "PH",
    "Worldwide",
    "Anywhere",
    "Anywhere in the World",
    "Global",
    "APAC",
    "Asia-Pacific",
    "Asia Pacific",
    "Asia",
    "Southeast Asia",
    "South East Asia",
    "All Locations",
)


def classify_workplace(job: Job) -> str:
    """Return remote, hybrid, onsite, or unknown."""
    if job.is_remote is True:
        text = f"{job.location_text} {job.title} {job.excerpt}"
        if _matches_any(text, HYBRID_PATTERNS) and not _matches_any(text, REMOTE_PATTERNS):
            return "hybrid"
        return "remote"
    if job.is_remote is False:
        text = f"{job.location_text} {job.title}"
        if _matches_any(text, HYBRID_PATTERNS):
            return "hybrid"
        return "onsite"
    blob = f"{job.location_text} {job.title} {job.excerpt} {strip_html(job.description)[:500]}"
    if _matches_any(blob, HYBRID_PATTERNS):
        return "hybrid"
    if _matches_any(blob, ONSITE_PATTERNS) and not _matches_any(blob, REMOTE_PATTERNS):
        return "onsite"
    if _matches_any(blob, REMOTE_PATTERNS):
        return "remote"
    return "unknown"


REGION_ONLY = (
    "apac", "asia", "asia-pacific", "asia pacific", "southeast asia", "south east asia",
    "emea", "europe", "european union", "eu", "latam", "latin america", "north america",
    "americas", "oceania", "anz", "dach", "nordics", "benelux", "middle east", "africa",
)


def eligibility_kind(job: Job, preferences: dict[str, Any]) -> str:
    """Return ph, worldwide, restricted, or unknown."""
    status = classify_location(job, preferences)
    text = f"{job.location_text} {job.title}"
    if status == "eligible":
        if re.search(r"(?<![A-Za-z])(Philippines|PH)(?![A-Za-z])", text, flags=re.IGNORECASE):
            return "ph"
        return "worldwide"
    if status == "ineligible":
        return "restricted"
    return "unknown"


def classify_location(job: Job, preferences: dict[str, Any]) -> str:
    """Return eligible, ineligible, or unknown."""
    loc_cfg = preferences.get("locations") or {}
    accept = list(loc_cfg.get("accept") or ACCEPT_PHRASES_DEFAULT)
    location = job.location_text or ""
    description_head = strip_html(job.description)[:800]
    haystack = f"{location} {job.title}"

    if loc_cfg.get("exclude_region_restricted"):
        explicit_ph = bool(re.search(r"(?<![A-Za-z])(Philippines|PH)(?![A-Za-z])", haystack, flags=re.IGNORECASE))
        worldwide = _accepts_philippines(haystack, [a for a in accept if a not in ("Philippines", "PH")])
        if explicit_ph or worldwide:
            if _explicitly_excludes_philippines(f"{haystack} {description_head}"):
                return "ineligible"
            return "eligible"
        if location.strip():
            return "ineligible"
        if _accepts_philippines(description_head, accept):
            return "eligible"
        return "unknown"

    if _accepts_philippines(haystack, accept) or _accepts_philippines(location, accept):
        if _explicitly_excludes_philippines(f"{haystack} {description_head}"):
            return "ineligible"
        return "eligible"

    if location.strip():
        if _looks_restricted(location) and not _accepts_philippines(location, accept):
            return "ineligible"
        # A named city/country that is not in the accept list is treated as restricted.
        if not _accepts_philippines(location, accept):
            return "ineligible"

    if _accepts_philippines(description_head, accept):
        return "eligible"
    if _looks_restricted(description_head) and not _accepts_philippines(description_head, accept):
        return "unknown"
    return "unknown"


def _accepts_philippines(text: str, accept: list[str]) -> bool:
    if not text:
        return False
    for phrase in accept:
        if phrase.upper() == "PH":
            if re.search(r"(?<![A-Za-z])PH(?![A-Za-z])", text):
                return True
            continue
        if phrase.lower() == "asia":
            if re.search(r"(?<![A-Za-z])Asia(?![A-Za-z-])", text, flags=re.IGNORECASE):
                return True
            continue
        if contains_phrase(text, phrase):
            return True
    lowered = text.lower()
    if "anywhere in the world" in lowered or "work from anywhere" in lowered:
        return True
    return False


def _explicitly_excludes_philippines(text: str) -> bool:
    lowered = text.lower()
    return bool(
        re.search(r"philippines.{0,40}(not eligible|cannot apply|except)", lowered)
        or re.search(r"(excluding|except|not open to).{0,40}philippines", lowered)
    )


def _looks_restricted(text: str) -> bool:
    lowered = f" {text.lower()} "
    for place in RESTRICTED_PLACES:
        if f" {place} " in lowered or lowered.strip().endswith(place):
            return True
        if contains_phrase(text, place):
            return True
    if re.search(r"\b(us|uk|eu)\s+only\b", text, flags=re.IGNORECASE):
        return True
    return False


def _matches_any(text: str, patterns: tuple[str, ...]) -> bool:
    return any(re.search(pattern, text, flags=re.IGNORECASE) for pattern in patterns)
