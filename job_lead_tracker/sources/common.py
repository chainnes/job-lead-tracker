"""Helpers shared by source adapters."""

from __future__ import annotations

from typing import Any

from job_lead_tracker.models import Job
from job_lead_tracker.textutil import parse_datetime, strip_html


def as_list(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, str):
        return [part.strip() for part in value.split(",") if part.strip()]
    if isinstance(value, (list, tuple)):
        items: list[str] = []
        for item in value:
            if isinstance(item, dict):
                label = item.get("name") or item.get("label") or item.get("location") or ""
                if label:
                    items.append(str(label))
            elif item not in (None, ""):
                items.append(str(item))
        return items
    return [str(value)]


def join_location(parts: list[str]) -> str:
    seen: list[str] = []
    for part in parts:
        cleaned = part.strip()
        if cleaned and cleaned not in seen:
            seen.append(cleaned)
    return ", ".join(seen)


def make_job(**kwargs: Any) -> Job:
    description = kwargs.get("description") or ""
    excerpt = kwargs.get("excerpt") or ""
    kwargs["description"] = strip_html(description) if "<" in str(description) else str(description)
    kwargs["excerpt"] = strip_html(excerpt) if "<" in str(excerpt) else str(excerpt)
    if kwargs.get("posted_at") is not None and not hasattr(kwargs["posted_at"], "tzinfo"):
        kwargs["posted_at"] = parse_datetime(kwargs["posted_at"])
    return Job(**kwargs)
