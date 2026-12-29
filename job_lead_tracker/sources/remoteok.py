"""Remote OK public API."""

from __future__ import annotations

from typing import Any

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import make_job
from job_lead_tracker.textutil import parse_datetime

API_URL = "https://remoteok.com/api"
ATTRIBUTION = "Remote OK"


def normalize_remoteok_job(raw: dict[str, Any]) -> Job:
    tags = raw.get("tags") or []
    salary_min = _as_float(raw.get("salary_min"))
    salary_max = _as_float(raw.get("salary_max"))
    currency = "USD" if salary_min or salary_max else None
    return make_job(
        source="remoteok",
        source_id=str(raw.get("id") or raw.get("slug") or ""),
        title=str(raw.get("position") or raw.get("title") or "").strip(),
        company=str(raw.get("company") or "Unknown company").strip(),
        url=str(raw.get("url") or raw.get("apply_url") or ""),
        location_text=str(raw.get("location") or "").strip(),
        is_remote=True,
        employment_type="",
        salary_min=salary_min,
        salary_max=salary_max,
        salary_currency=currency,
        salary_period="annual" if currency else None,
        description=str(raw.get("description") or ""),
        posted_at=parse_datetime(raw.get("date") or raw.get("epoch")),
        tags=[str(item) for item in tags],
        attribution=ATTRIBUTION,
    )


def fetch_remoteok(client: HttpClient) -> list[Job]:
    payload = client.get_json(API_URL)
    if not isinstance(payload, list):
        raise ValueError("Remote OK API did not return a list")
    jobs: list[Job] = []
    for raw in payload:
        if not isinstance(raw, dict):
            continue
        if "legal" in raw and "id" not in raw:
            continue
        if not raw.get("id") and not raw.get("position"):
            continue
        jobs.append(normalize_remoteok_job(raw))
    return jobs


def _as_float(value: Any) -> float | None:
    if value in (None, "", 0, "0"):
        return None
    try:
        amount = float(value)
    except (TypeError, ValueError):
        return None
    return amount or None
