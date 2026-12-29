"""Jobicy public jobs API."""

from __future__ import annotations

import logging
from typing import Any

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import make_job
from job_lead_tracker.textutil import parse_datetime

LOGGER = logging.getLogger(__name__)
API_URL = "https://jobicy.com/api/jobs"
ATTRIBUTION = "Jobicy"


def normalize_jobicy_job(raw: dict[str, Any]) -> Job:
    job_type = raw.get("jobType") or []
    if isinstance(job_type, list):
        employment = ", ".join(str(item) for item in job_type)
    else:
        employment = str(job_type)
    industry = raw.get("jobIndustry") or []
    tags = [str(item) for item in industry] if isinstance(industry, list) else [str(industry)]
    return make_job(
        source="jobicy",
        source_id=str(raw.get("id") or raw.get("url") or ""),
        title=str(raw.get("jobTitle") or "").strip(),
        company=str(raw.get("companyName") or "Unknown company").strip(),
        url=str(raw.get("url") or ""),
        location_text=str(raw.get("jobGeo") or "").strip(),
        is_remote=True,
        employment_type=employment,
        salary_min=_as_float(raw.get("salaryMin")),
        salary_max=_as_float(raw.get("salaryMax")),
        salary_currency=(str(raw["salaryCurrency"]).upper() if raw.get("salaryCurrency") else None),
        salary_period=str(raw.get("salaryPeriod") or "") or None,
        description=str(raw.get("jobDescription") or ""),
        excerpt=str(raw.get("jobExcerpt") or ""),
        posted_at=parse_datetime(raw.get("pubDate")),
        tags=tags,
        attribution=ATTRIBUTION,
    )


def fetch_jobicy(client: HttpClient, queries: list[str]) -> list[Job]:
    jobs: dict[str, Job] = {}
    param_sets: list[dict[str, str]] = [
        {"count": "100", "geo": "philippines"},
        {"count": "100", "geo": "apac"},
    ]
    for query in queries:
        param_sets.append({"count": "50", "geo": "philippines", "tag": query})

    for params in param_sets:
        payload = client.get_json(API_URL, params=params)
        raw_jobs = payload.get("jobs") or []
        LOGGER.info("Jobicy %s returned %s jobs", params, len(raw_jobs))
        for raw in raw_jobs:
            job = normalize_jobicy_job(raw)
            if job.source_id:
                jobs[job.source_id] = job
    return list(jobs.values())


def _as_float(value: Any) -> float | None:
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
