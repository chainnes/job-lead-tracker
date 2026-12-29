"""Remotive public remote-jobs API. One request per daily run."""

from __future__ import annotations

from typing import Any

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import make_job
from job_lead_tracker.textutil import parse_datetime, parse_salary_text

API_URL = "https://remotive.com/api/remote-jobs"
ATTRIBUTION = "Remotive"


def normalize_remotive_job(raw: dict[str, Any]) -> Job:
    salary_text = str(raw.get("salary") or "").strip()
    salary_min, salary_max, currency = parse_salary_text(salary_text)
    return make_job(
        source="remotive",
        source_id=str(raw.get("id") or raw.get("url") or ""),
        title=str(raw.get("title") or "").strip(),
        company=str(raw.get("company_name") or "Unknown company").strip(),
        url=str(raw.get("url") or ""),
        location_text=str(raw.get("candidate_required_location") or "").strip(),
        is_remote=True,
        employment_type=str(raw.get("job_type") or "").replace("_", " "),
        salary_min=salary_min,
        salary_max=salary_max,
        salary_currency=currency,
        salary_text=salary_text,
        description=str(raw.get("description") or ""),
        posted_at=parse_datetime(raw.get("publication_date")),
        tags=[str(item) for item in (raw.get("tags") or [])],
        attribution=ATTRIBUTION,
    )


def fetch_remotive(client: HttpClient) -> list[Job]:
    payload = client.get_json(API_URL)
    raw_jobs = payload.get("jobs") if isinstance(payload, dict) else payload
    if not isinstance(raw_jobs, list):
        raise ValueError("Remotive API did not return a jobs list")
    return [normalize_remotive_job(raw) for raw in raw_jobs if isinstance(raw, dict)]
