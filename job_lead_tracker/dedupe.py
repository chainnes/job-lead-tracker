"""Deduplicate jobs within a run and against previously emailed hashes."""

from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from job_lead_tracker.models import Job, RankedJob
from job_lead_tracker.textutil import slug_key


def source_hash(job: Job) -> str:
    return _hash(f"{job.source}:{job.source_id}")


def identity_hash(job: Job) -> str:
    return _hash(f"{slug_key(job.company)}|{slug_key(job.title)}")


def job_hashes(job: Job) -> list[str]:
    return [source_hash(job), identity_hash(job)]


def dedupe_run(jobs: list[RankedJob]) -> list[RankedJob]:
    seen_source: set[str] = set()
    seen_identity: set[str] = set()
    unique: list[RankedJob] = []
    for item in jobs:
        source_key = source_hash(item.job)
        identity_key = identity_hash(item.job)
        if source_key in seen_source or identity_key in seen_identity:
            continue
        seen_source.add(source_key)
        seen_identity.add(identity_key)
        unique.append(item)
    return unique


class SeenStore:
    def __init__(self, path: Path, retention_days: int = 90) -> None:
        self.path = path
        self.retention_days = retention_days
        self.jobs: dict[str, str] = {}
        self.load()

    def load(self) -> None:
        if not self.path.is_file():
            self.jobs = {}
            return
        payload = json.loads(self.path.read_text(encoding="utf-8") or "{}")
        raw_jobs = payload.get("jobs") or {}
        if isinstance(raw_jobs, dict):
            self.jobs = {str(key): str(value) for key, value in raw_jobs.items()}
        else:
            self.jobs = {}
        self.prune()

    def prune(self, now: datetime | None = None) -> None:
        now = now or datetime.now(tz=UTC)
        cutoff = now - timedelta(days=self.retention_days)
        kept: dict[str, str] = {}
        for key, stamp in self.jobs.items():
            try:
                seen_at = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
            except ValueError:
                continue
            if seen_at.tzinfo is None:
                seen_at = seen_at.replace(tzinfo=UTC)
            if seen_at >= cutoff:
                kept[key] = stamp
        self.jobs = kept

    def already_sent(self, job: Job) -> bool:
        return any(key in self.jobs for key in job_hashes(job))

    def mark_sent(self, jobs: list[Job], now: datetime | None = None) -> None:
        stamp = (now or datetime.now(tz=UTC)).replace(microsecond=0).isoformat()
        for job in jobs:
            for key in job_hashes(job):
                self.jobs[key] = stamp

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        payload: dict[str, Any] = {"version": 1, "jobs": dict(sorted(self.jobs.items()))}
        self.path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def _hash(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()
