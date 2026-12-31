"""Transparent rule-based ranking. Currency is a preference, not a hard filter."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from typing import Any

from job_lead_tracker.filters import matching_include
from job_lead_tracker.models import FilterDecision, Job, RankedJob
from job_lead_tracker.textutil import contains_phrase


def rank_job(job: Job, decision: FilterDecision, preferences: dict[str, Any]) -> RankedJob:
    ranking = preferences.get("ranking") or {}
    titles = preferences.get("titles") or {}
    compensation = preferences.get("compensation") or {}
    score = 0
    notes: list[str] = []

    include_hit = None
    for phrase in titles.get("include") or []:
        if contains_phrase(job.title, str(phrase)):
            include_hit = str(phrase)
            break
    if include_hit:
        points = int(ranking.get("exact_title_match") or 30)
        score += points
        notes.append(f"+{points} exact title match ({include_hit})")
    elif matching_include(job.title, preferences):
        points = int(ranking.get("synonym_title_match") or 20)
        score += points
        notes.append(f"+{points} synonym title match")

    currency = (job.salary_currency or "").upper()
    preferred = [str(item).upper() for item in compensation.get("preferred_currencies") or ["USD", "AUD"]]
    local = str(compensation.get("local_currency") or "PHP").upper()
    if currency in preferred:
        points = int(ranking.get("preferred_currency") or 20)
        score += points
        notes.append(f"+{points} preferred currency ({currency})")
    elif currency and currency != local and compensation.get("other_foreign_currencies_preferred", True):
        points = int(ranking.get("other_foreign_currency") or 10)
        score += points
        notes.append(f"+{points} foreign currency ({currency})")
    elif currency == local or _mentions_php(job):
        points = int(ranking.get("local_currency_only") or -15)
        score += points
        notes.append(f"{points} local currency only")

    if decision.location_status == "eligible" and contains_phrase(job.location_text, "Philippines"):
        points = int(ranking.get("philippines_explicit") or 10)
        score += points
        notes.append(f"+{points} Philippines listed")
    elif decision.location_status == "eligible" and contains_phrase(job.location_text + " " + job.title, "PH"):
        points = int(ranking.get("philippines_explicit") or 10)
        score += points
        notes.append(f"+{points} Philippines listed")

    if decision.schedule_status in {"confirmed", "flexible"}:
        points = int(ranking.get("confirmed_schedule") or 15)
        score += points
        notes.append(f"+{points} confirmed schedule")

    blob = job.searchable_text
    keywords = ranking.get("good_keywords") or []
    if any(contains_phrase(blob, str(keyword)) for keyword in keywords):
        points = int(ranking.get("climate_or_social_good") or 10)
        score += points
        notes.append(f"+{points} climate or social-good keywords")

    if job.posted_at and job.posted_at >= datetime.now(tz=UTC) - timedelta(days=3):
        points = int(ranking.get("posted_within_3_days") or 5)
        score += points
        notes.append(f"+{points} posted within 3 days")

    if decision.contract_type in {"contract", "part_time", "freelance"}:
        points = int(ranking.get("contract_type_stated") or 5)
        score += points
        notes.append(f"+{points} {decision.contract_type.replace('_', ' ')} role")

    return RankedJob(
        job=job,
        decision=decision,
        score=score,
        score_notes=notes,
        hire_speed=hire_speed(job, decision),
    )


def hire_speed(job: Job, decision: FilterDecision) -> int:
    """0-100 estimate of how quickly a posting is likely to move. Higher is faster."""
    speed = 40
    if job.posted_at:
        age = (datetime.now(tz=UTC) - job.posted_at).days
        speed += 30 if age <= 2 else 20 if age <= 7 else 5 if age <= 21 else -10
    if decision.contract_type in {"contract", "freelance"}:
        speed += 15
    elif decision.contract_type == "part_time":
        speed += 10
    if decision.pay_currency:
        speed += 5
    if decision.eligibility == "ph":
        speed += 10
    return max(0, min(100, speed))


def sort_ranked(jobs: list[RankedJob]) -> list[RankedJob]:
    return sorted(jobs, key=lambda item: (-item.score, item.job.title.lower()))


def _mentions_php(job: Job) -> bool:
    text = f"{job.salary_text} {job.salary_currency or ''}".upper()
    return "PHP" in text or "₱" in (job.salary_text or "")
