"""Hard filters driven by config/preferences.yaml. Exclusions always win."""

from __future__ import annotations

from typing import Any

from job_lead_tracker.classify import contract_type, mentions_dollar, pay_details
from job_lead_tracker.location import classify_location, classify_workplace, eligibility_kind
from job_lead_tracker.models import FilterDecision, Job
from job_lead_tracker.schedule import classify_schedule
from job_lead_tracker.textutil import contains_phrase, strip_html


def evaluate_job(job: Job, preferences: dict[str, Any]) -> FilterDecision:
    reasons: list[str] = []
    title = job.title or ""

    excluded = matching_exclusion(title, preferences)
    if excluded:
        return FilterDecision(status="reject", reasons=[f"Excluded title rule: {excluded}"])

    if not matching_include(title, preferences):
        return FilterDecision(status="reject", reasons=["Title does not match the include list"])

    duty_status, duty_reason = classify_core_duties(job, preferences)
    if duty_status == "reject":
        return FilterDecision(status="reject", reasons=[duty_reason])

    workplace = classify_workplace(job)
    remote_only = bool((preferences.get("locations") or {}).get("remote_only", True))
    if remote_only and workplace in {"hybrid", "onsite"}:
        return FilterDecision(status="reject", reasons=[f"Not fully remote ({workplace})"])

    location_status = classify_location(job, preferences)
    if location_status == "ineligible":
        return FilterDecision(
            status="reject",
            reasons=["Location is not open to the Philippines"],
            location_status=location_status,
        )

    schedule_status, schedule_label = classify_schedule(job, preferences)
    schedule_cfg = preferences.get("schedule") or {}
    rejected_schedules = {"too_late"}
    if schedule_cfg.get("exclude_night_shift", False):
        rejected_schedules.add("overnight")
    if schedule_cfg.get("exclude_required_overlap", False):
        rejected_schedules.add("overlap")
    if schedule_status in rejected_schedules:
        return FilterDecision(
            status="reject",
            reasons=[schedule_label],
            location_status=location_status,
            schedule_status=schedule_status,
            schedule_label=schedule_label,
        )

    employment = preferences.get("employment_types") or {}
    kind = contract_type(job)
    allowed = employment.get("allow")
    if allowed and kind in set(employment.get("exclude") or []):
        return FilterDecision(status="reject", reasons=[f"Employment type not accepted ({kind.replace('_', ' ')})"], contract_type=kind)
    if allowed and kind != "unknown" and kind not in set(allowed):
        return FilterDecision(status="reject", reasons=[f"Employment type not accepted ({kind})"], contract_type=kind)

    compensation = preferences.get("compensation") or {}
    currency, hourly, monthly = pay_details(job, preferences)
    eligibility = eligibility_kind(job, preferences)
    common = dict(
        location_status=location_status,
        schedule_status=schedule_status,
        schedule_label=schedule_label,
        contract_type=kind,
        eligibility=eligibility,
        pay_currency=currency,
        pay_hourly_usd=hourly,
        pay_monthly_usd=monthly,
    )
    if compensation.get("exclude_local_currency") and _php_only(job, compensation):
        return FilterDecision(status="reject", reasons=["Local PHP pay is excluded"], **common)
    dollars = {str(c).upper() for c in compensation.get("preferred_currencies") or []}
    if compensation.get("exclude_non_dollar_currency") and currency and currency not in dollars and not mentions_dollar(job, preferences):
        return FilterDecision(status="reject", reasons=[f"Pay is not in a dollar currency ({currency})"], **common)

    review_reasons: list[str] = []
    if workplace == "unknown":
        review_reasons.append("Remote status is unclear")
    if location_status == "unknown":
        review_reasons.append("Location eligibility is unclear")
    if schedule_status in {"unknown", "overnight", "overlap"}:
        review_reasons.append(schedule_label)
    if allowed and kind == "unknown" and employment.get("unknown", "review") == "review":
        review_reasons.append("Contract type is not stated")
    if duty_status == "review":
        review_reasons.append(duty_reason)

    if review_reasons:
        return FilterDecision(status="review", reasons=review_reasons, **common)

    reasons.append("Passed remote, location, title, and schedule checks")
    return FilterDecision(status="match", reasons=reasons, **common)


def matching_include(title: str, preferences: dict[str, Any]) -> str | None:
    titles = preferences.get("titles") or {}
    for phrase in titles.get("include") or []:
        if contains_phrase(title, str(phrase)):
            return str(phrase)
    synonyms = titles.get("synonyms") or {}
    for group in synonyms.values():
        for phrase in group or []:
            if contains_phrase(title, str(phrase)):
                return str(phrase)
    return None


def matching_exclusion(title: str, preferences: dict[str, Any]) -> str | None:
    exclude_titles = ((preferences.get("exclude") or {}).get("titles") or {})
    for group in exclude_titles.values():
        for phrase in group or []:
            if contains_phrase(title, str(phrase)):
                return str(phrase)
    return None


def classify_core_duties(job: Job, preferences: dict[str, Any]) -> tuple[str, str]:
    duties = ((preferences.get("exclude") or {}).get("core_duties") or {})
    description = strip_html(job.description or job.excerpt)
    title = job.title or ""
    for phrases in duties.values():
        for phrase in phrases or []:
            phrase = str(phrase)
            if contains_phrase(title, phrase):
                return "reject", f"Core duty exclusion in title: {phrase}"
            count = _count_phrase(description, phrase)
            if count >= 2 or (count == 1 and _looks_like_core_duty(description, phrase)):
                return "reject", f"Core duty exclusion: {phrase}"
            if count == 1:
                return "review", f"Possible core-duty mention: {phrase}"
    return "ok", ""


def _count_phrase(text: str, phrase: str) -> int:
    if not text or not phrase:
        return 0
    count = 0
    start = 0
    lowered = text.lower()
    needle = phrase.lower()
    while True:
        index = lowered.find(needle, start)
        if index < 0:
            return count
        count += 1
        start = index + len(needle)


def _looks_like_core_duty(description: str, phrase: str) -> bool:
    lowered = description.lower()
    index = lowered.find(phrase.lower())
    if index < 0:
        return False
    window = lowered[max(0, index - 80) : index + len(phrase) + 80]
    markers = (
        "responsib",
        "you will",
        "duties",
        "role involves",
        "primary",
        "day to day",
        "day-to-day",
        "must",
        "required to",
    )
    return any(marker in window for marker in markers) or index < 280


def _php_only(job: Job, compensation: dict[str, Any]) -> bool:
    local = str(compensation.get("local_currency") or "PHP").upper()
    currency = (job.salary_currency or "").upper()
    if currency == local:
        return True
    text = f"{job.salary_text} {job.salary_currency or ''}".upper()
    preferred = [str(item).upper() for item in compensation.get("preferred_currencies") or []]
    if currency and currency != local:
        return False
    if any(code in text for code in preferred):
        return False
    return "PHP" in text or "₱" in (job.salary_text or "")
