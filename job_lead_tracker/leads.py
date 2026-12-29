"""Keep a rolling history of collected leads for the dashboard."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from job_lead_tracker.textutil import parse_datetime, slug_key

LOGGER = logging.getLogger(__name__)
BUCKETS = ("matches", "review")


def _identity(record: dict[str, Any]) -> str:
    return f"{slug_key(str(record.get('company', '')))}|{slug_key(str(record.get('title', '')))}"


def load_leads(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        LOGGER.warning("Could not read %s; starting a new lead history", path)
        return {}
    return data if isinstance(data, dict) else {}


def merge_leads(
    previous: dict[str, Any],
    current: dict[str, Any],
    now: datetime | None = None,
    retention_days: int = 90,
    max_leads: int = 500,
) -> dict[str, Any]:
    """Add today's leads to earlier ones. A known lead keeps its first ID and date,
    so statuses saved in the dashboard stay attached to it."""
    now = now or datetime.now(tz=UTC)
    stamp = now.replace(microsecond=0).isoformat()
    cutoff = now - timedelta(days=retention_days)

    kept: list[tuple[str, dict[str, Any]]] = []
    by_id: dict[str, int] = {}
    by_identity: dict[str, int] = {}

    for bucket in BUCKETS:
        for record in previous.get(bucket) or []:
            record = dict(record)
            record.setdefault("collected_at", previous.get("generated_at") or stamp)
            by_id[str(record.get("id"))] = len(kept)
            by_identity[_identity(record)] = len(kept)
            kept.append((bucket, record))

    for bucket in BUCKETS:
        for record in current.get(bucket) or []:
            record = dict(record)
            index = by_id.get(str(record.get("id")), by_identity.get(_identity(record)))
            if index is None:
                record["collected_at"] = stamp
                by_id[str(record.get("id"))] = len(kept)
                by_identity[_identity(record)] = len(kept)
                kept.append((bucket, record))
                continue
            old = kept[index][1]
            record["id"] = old.get("id")
            record["collected_at"] = old["collected_at"]
            for field in ("llm_summary", "llm_fit"):
                record[field] = record.get(field) or old.get(field)
            kept[index] = (bucket, record)

    def collected(item: tuple[str, dict[str, Any]]) -> datetime:
        return parse_datetime(item[1].get("collected_at")) or now

    kept = [item for item in kept if collected(item) >= cutoff]
    kept.sort(key=lambda item: (collected(item), item[1].get("score") or 0), reverse=True)
    kept = kept[:max_leads]

    merged = dict(current)
    merged["generated_at"] = stamp
    for bucket in BUCKETS:
        merged[bucket] = [record for name, record in kept if name == bucket]
    return merged
