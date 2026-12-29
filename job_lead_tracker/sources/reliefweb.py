"""ReliefWeb jobs RSS. The JSON API needs a pre-approved app name, so it stays unused."""

from __future__ import annotations

from typing import Any

import feedparser

from job_lead_tracker.http import HttpClient, HttpError
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import make_job
from job_lead_tracker.textutil import parse_datetime, strip_html

RSS_URLS = (
    "https://reliefweb.int/jobs/rss.xml",
    "https://feeds.feedburner.com/reliefweb/jobs",
)
ATTRIBUTION = "ReliefWeb"


def normalize_reliefweb_entry(entry: dict[str, Any]) -> Job:
    title = str(entry.get("title") or "").strip()
    company = ""
    role = title
    if " - " in title:
        # ReliefWeb titles are often "Job Title - Organization".
        role, company = [part.strip() for part in title.rsplit(" - ", 1)]
    categories = []
    for item in entry.get("tags") or []:
        if isinstance(item, dict) and item.get("term"):
            categories.append(str(item["term"]))
        elif item:
            categories.append(str(item))
    description = str(entry.get("description") or entry.get("summary") or "")
    location = ", ".join(categories)
    remote_hint = any("remote" in item.lower() or "home-based" in item.lower() for item in categories)
    if "remote" in strip_html(description).lower() or "home-based" in title.lower():
        remote_hint = True
    link = str(entry.get("link") or entry.get("id") or "")
    return make_job(
        source="reliefweb",
        source_id=str(entry.get("id") or link),
        title=role or title,
        company=company or "Unknown organization",
        url=link,
        location_text=location,
        is_remote=True if remote_hint else None,
        description=description,
        excerpt=strip_html(description)[:280],
        posted_at=parse_datetime(entry.get("published") or entry.get("updated")),
        tags=categories,
        attribution=ATTRIBUTION,
    )


def fetch_reliefweb(client: HttpClient) -> list[Job]:
    errors: list[str] = []
    for url in RSS_URLS:
        try:
            xml_text = client.get_text(url)
        except HttpError as exc:
            errors.append(f"{url}: {exc}")
            continue
        parsed = feedparser.parse(xml_text)
        if parsed.entries:
            return [normalize_reliefweb_entry(entry) for entry in parsed.entries]
        errors.append(f"{url}: feed contained no job items")
    raise HttpError("; ".join(errors) or "ReliefWeb RSS unavailable")
