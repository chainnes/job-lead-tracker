"""Working Nomads exposed jobs JSON endpoint."""

from __future__ import annotations

from typing import Any

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import make_job
from job_lead_tracker.textutil import parse_datetime

API_URL = "https://www.workingnomads.com/api/exposed_jobs/"
ATTRIBUTION = "Working Nomads"


def normalize_working_nomads_job(raw: dict[str, Any]) -> Job:
    tags = raw.get("tags") or ""
    tag_list = [part.strip() for part in str(tags).split(",") if part.strip()]
    category = str(raw.get("category_name") or "").strip()
    if category:
        tag_list.append(category)
    url = str(raw.get("url") or "")
    return make_job(
        source="working_nomads",
        source_id=url or str(raw.get("title") or ""),
        title=str(raw.get("title") or "").strip(),
        company=str(raw.get("company_name") or "Unknown company").strip(),
        url=url,
        location_text=str(raw.get("location") or "").strip(),
        is_remote=True,
        description=str(raw.get("description") or ""),
        posted_at=parse_datetime(raw.get("pub_date")),
        tags=tag_list,
        attribution=ATTRIBUTION,
    )


def fetch_working_nomads(client: HttpClient) -> list[Job]:
    payload = client.get_json(API_URL)
    if not isinstance(payload, list):
        raise ValueError("Working Nomads API did not return a list")
    return [normalize_working_nomads_job(raw) for raw in payload if isinstance(raw, dict)]
