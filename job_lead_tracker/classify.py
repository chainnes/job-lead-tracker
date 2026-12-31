"""Classify contract type, pay, and role category for filtering and the dashboard."""

from __future__ import annotations

import re
from typing import Any

from job_lead_tracker.models import Job
from job_lead_tracker.textutil import contains_phrase, strip_html

# Rough conversion to US dollars, only for comparing pay across dollar currencies.
USD_RATES = {
    "USD": 1.0, "AUD": 0.66, "CAD": 0.73, "NZD": 0.60, "SGD": 0.75,
    "HKD": 0.128, "BND": 0.75, "FJD": 0.44, "TWD": 0.031,
}

HOURS_PER_MONTH = 160

CATEGORIES = {
    "ai_automation": ("AI automation", ("ai automation", "automation engineer", "automation developer", "automation specialist", "n8n", "make.com", "zapier", "workflow automation", "integration engineer", "no-code", "low-code")),
    "ai_agents": ("AI agents and LLMs", ("llm", "ai agent", "ai agents", "agent engineer", "agentic", "generative ai", "genai", "prompt engineer")),
    "ai_implementation": ("AI implementation", ("ai implementation", "ai solutions", "ai engineer", "applied ai", "machine learning engineer")),
}


def contract_type(job: Job) -> str:
    """Return contract, part_time, freelance, full_time, internship, or unknown."""
    text = f"{job.employment_type} {job.title}".lower().replace("_", " ").replace("-", " ")
    body = strip_html(job.description)[:1500].lower()
    if re.search(r"\bintern(ship)?\b", text):
        return "internship"
    if re.search(r"\b(freelance|freelancer)\b", text) or re.search(r"\bfreelance\b", body[:400]):
        return "freelance"
    if re.search(r"\bpart ?time\b", text) or re.search(r"\bpart[- ]time\b", body[:400]):
        return "part_time"
    if re.search(r"\b(contract|contractor|temporary|fixed term|project based)\b", text):
        return "contract"
    if re.search(r"\b(full ?time|permanent|regular)\b", text):
        return "full_time"
    if re.search(r"\b(independent contractor|contract role|contract position|contract basis)\b", body):
        return "contract"
    if re.search(r"\bfull[- ]time\b", body[:400]):
        return "full_time"
    return "unknown"


def pay_details(job: Job, preferences: dict[str, Any]) -> tuple[str, float | None, float | None]:
    """Return (currency, hourly USD estimate, monthly USD estimate) using the top of the range."""
    comp = preferences.get("compensation") or {}
    dollars = {str(c).upper() for c in comp.get("preferred_currencies") or USD_RATES}
    currency = (job.salary_currency or "").upper()
    text = f"{job.salary_text} {job.salary_currency or ''}".upper()
    if not currency:
        for code in dollars | {"PHP", "EUR", "GBP"}:
            if re.search(rf"\b{code}\b", text):
                currency = code
                break
        if not currency and ("$" in text):
            currency = "USD"
        if not currency and "₱" in text:
            currency = "PHP"
    amount = job.salary_max or job.salary_min
    if amount is None:
        return currency, None, None
    rate = USD_RATES.get(currency)
    if rate is None:
        return currency, None, None
    usd = amount * rate
    period = (job.salary_period or "").lower()
    blob = f"{period} {job.salary_text}".lower()
    if "hour" in blob or "/hr" in blob or "hr" == period:
        hourly = usd
    elif "month" in blob or usd < 20000:
        hourly = usd / HOURS_PER_MONTH
    else:
        hourly = usd / (HOURS_PER_MONTH * 12)
    return currency, round(hourly, 2), round(hourly * HOURS_PER_MONTH, 2)


def category(job: Job) -> str:
    title = job.title.lower()
    for key, (_label, words) in CATEGORIES.items():
        if any(word in title for word in words):
            return key
    blob = f"{job.title} {job.excerpt}".lower()
    for key, (_label, words) in CATEGORIES.items():
        if any(word in blob for word in words):
            return key
    return "other"


def mentions_dollar(job: Job, preferences: dict[str, Any]) -> bool:
    comp = preferences.get("compensation") or {}
    dollars = [str(c).upper() for c in comp.get("preferred_currencies") or []]
    text = f"{job.salary_currency or ''} {job.salary_text}".upper()
    return any(re.search(rf"\b{code}\b", text) for code in dollars) or "$" in text


def has_phrase(text: str, phrase: str) -> bool:
    return contains_phrase(text, phrase)
