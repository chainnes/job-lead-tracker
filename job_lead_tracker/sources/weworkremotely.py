"""We Work Remotely RSS feed."""

from __future__ import annotations

from typing import Any

import feedparser

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import join_location, make_job
from job_lead_tracker.textutil import parse_datetime, strip_html

RSS_URL = "https://weworkremotely.com/remote-jobs.rss"
ATTRIBUTION = "We Work Remotely"


def normalize_wwr_entry(entry: dict[str, Any]) -> Job:
    title = str(entry.get("title") or "").strip()
    company = ""
    role = title
    if ":" in title:
        company, role = [part.strip() for part in title.split(":", 1)]
    region = str(entry.get("region") or "").strip()
    country = str(entry.get("country") or "").strip()
    location = join_location([region, country])
    link = str(entry.get("link") or entry.get("id") or "")
    guid = str(entry.get("id") or link)
    description = str(entry.get("description") or entry.get("summary") or "")
    return make_job(
        source="weworkremotely",
        source_id=guid,
        title=role or title,
        company=company or "Unknown company",
        url=link,
        location_text=location,
        is_remote=True,
        employment_type=str(entry.get("type") or ""),
        description=description,
        excerpt=strip_html(description)[:280],
        posted_at=parse_datetime(entry.get("published") or entry.get("updated")),
        tags=[str(entry.get("category") or ""), str(entry.get("skills") or "")],
        attribution=ATTRIBUTION,
    )


def fetch_weworkremotely(client: HttpClient) -> list[Job]:
    xml_text = client.get_text(RSS_URL)
    parsed = feedparser.parse(xml_text)
    if parsed.bozo and not parsed.entries:
        raise ValueError(f"We Work Remotely RSS could not be parsed: {parsed.bozo_exception}")
    return [normalize_wwr_entry(entry) for entry in parsed.entries]
