"""Himalayas remote jobs API."""

from __future__ import annotations

import logging
from typing import Any

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import join_location, make_job
from job_lead_tracker.textutil import parse_datetime

LOGGER = logging.getLogger(__name__)
SEARCH_URL = "https://himalayas.app/jobs/api/search"
ATTRIBUTION = "Himalayas"


def normalize_himalayas_job(raw: dict[str, Any]) -> Job:
    restrictions = raw.get("locationRestrictions") or []
    if isinstance(restrictions, list) and not restrictions:
        location = "Worldwide"
    else:
        location = join_location([str(item) for item in restrictions])
    guid = str(raw.get("guid") or raw.get("applicationLink") or raw.get("title") or "")
    return make_job(
        source="himalayas",
        source_id=guid,
        title=str(raw.get("title") or "").strip(),
        company=str(raw.get("companyName") or "Unknown company").strip(),
        url=str(raw.get("applicationLink") or guid),
        location_text=location,
        is_remote=True,
        employment_type=str(raw.get("employmentType") or ""),
        salary_min=_as_float(raw.get("minSalary")),
        salary_max=_as_float(raw.get("maxSalary")),
        salary_currency=(str(raw["currency"]).upper() if raw.get("currency") else None),
        salary_period=str(raw.get("salaryPeriod") or "") or None,
        description=str(raw.get("description") or ""),
        excerpt=str(raw.get("excerpt") or ""),
        posted_at=parse_datetime(raw.get("pubDate")),
        tags=[str(item) for item in (raw.get("categories") or [])],
        attribution=ATTRIBUTION,
        extra={"timezone_restrictions": raw.get("timezoneRestrictions") or []},
    )


def fetch_himalayas(
    client: HttpClient,
    queries: list[str],
    api_key: str = "",
    pages_per_query: int = 2,
) -> list[Job]:
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else None
    jobs: dict[str, Job] = {}
    searches: list[dict[str, str]] = []
    for query in queries:
        searches.append({"q": query, "country": "PH", "ai_training": "hide", "sort": "recent"})
        searches.append({"q": query, "worldwide": "true", "ai_training": "hide", "sort": "recent"})

    for params in searches:
        for page in range(1, pages_per_query + 1):
            page_params = dict(params)
            page_params["page"] = str(page)
            payload = client.get_json(SEARCH_URL, headers=headers, params=page_params)
            raw_jobs = payload.get("jobs") or []
            LOGGER.info(
                "Himalayas q=%s scope=%s page=%s returned %s jobs",
                params.get("q"),
                params.get("country") or "worldwide",
                page,
                len(raw_jobs),
            )
            for raw in raw_jobs:
                job = normalize_himalayas_job(raw)
                if job.source_id:
                    jobs[job.source_id] = job
            if len(raw_jobs) < 20:
                break
    return list(jobs.values())


def _as_float(value: Any) -> float | None:
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
