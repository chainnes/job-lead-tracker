"""Arbeitnow job-board API. Disabled by default because coverage is mostly Europe."""

from __future__ import annotations

from typing import Any

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import make_job
from job_lead_tracker.textutil import parse_datetime

API_URL = "https://www.arbeitnow.com/api/job-board-api"
ATTRIBUTION = "Arbeitnow"


def normalize_arbeitnow_job(raw: dict[str, Any]) -> Job:
    job_types = raw.get("job_types") or []
    employment = ", ".join(str(item) for item in job_types) if isinstance(job_types, list) else str(job_types)
    return make_job(
        source="arbeitnow",
        source_id=str(raw.get("slug") or raw.get("url") or ""),
        title=str(raw.get("title") or "").strip(),
        company=str(raw.get("company_name") or "Unknown company").strip(),
        url=str(raw.get("url") or ""),
        location_text=str(raw.get("location") or "").strip(),
        is_remote=bool(raw.get("remote")) if raw.get("remote") is not None else None,
        employment_type=employment,
        description=str(raw.get("description") or ""),
        posted_at=parse_datetime(raw.get("created_at")),
        tags=[str(item) for item in (raw.get("tags") or [])],
        attribution=ATTRIBUTION,
    )


def fetch_arbeitnow(client: HttpClient) -> list[Job]:
    payload = client.get_json(API_URL, params={"page": 1})
    raw_jobs = payload.get("data") if isinstance(payload, dict) else payload
    if not isinstance(raw_jobs, list):
        raise ValueError("Arbeitnow API did not return a data list")
    return [normalize_arbeitnow_job(raw) for raw in raw_jobs if isinstance(raw, dict)]
