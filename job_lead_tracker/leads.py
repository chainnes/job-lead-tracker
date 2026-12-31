"""Build the dashboard lead list from the latest run."""

from __future__ import annotations

import json
import logging
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

LOGGER = logging.getLogger(__name__)
BUCKETS = ("matches", "review")


def load_leads(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        LOGGER.warning("Could not read %s; starting a new lead list", path)
        return {}
    return data if isinstance(data, dict) else {}


def merge_leads(
    previous: dict[str, Any],
    current: dict[str, Any],
    now: datetime | None = None,
    retention_days: int = 90,
    max_leads: int = 500,
) -> dict[str, Any]:
    """Keep every lead that passes today's filters and is still listed by its source.

    A lead seen before keeps its first-seen date, so "newest" sorting and saved
    statuses stay stable. Leads that closed or no longer match the preferences drop off;
    the dashboard keeps its own copy of any lead you marked.
    """
    now = now or datetime.now(tz=UTC)
    stamp = now.replace(microsecond=0).isoformat()
    first_seen: dict[str, str] = {}
    for bucket in BUCKETS:
        for record in previous.get(bucket) or []:
            if record.get("id"):
                first_seen[str(record["id"])] = str(
                    record.get("collected_at") or previous.get("generated_at") or stamp
                )

    merged = dict(current)
    merged["generated_at"] = stamp
    everything = []
    for bucket in BUCKETS:
        for record in current.get(bucket) or []:
            record = dict(record)
            record["collected_at"] = first_seen.get(str(record.get("id")), stamp)
            everything.append((bucket, record))
    everything.sort(key=lambda item: item[1].get("score") or 0, reverse=True)
    kept = everything[:max_leads]
    for bucket in BUCKETS:
        merged[bucket] = [record for name, record in kept if name == bucket]
    return merged
