"""Shared data structures used across fetch, filter, and digest steps."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from typing import Any


@dataclass
class Job:
    """One listing after it has been converted into the common format."""

    source: str
    source_id: str
    title: str
    company: str
    url: str
    location_text: str = ""
    is_remote: bool | None = None
    employment_type: str = ""
    salary_min: float | None = None
    salary_max: float | None = None
    salary_currency: str | None = None
    salary_period: str | None = None
    salary_text: str = ""
    description: str = ""
    excerpt: str = ""
    posted_at: datetime | None = None
    tags: list[str] = field(default_factory=list)
    attribution: str = ""
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def searchable_text(self) -> str:
        parts = [
            self.title,
            self.company,
            self.location_text,
            self.employment_type,
            self.salary_text,
            self.excerpt,
            self.description,
            " ".join(self.tags),
        ]
        return " ".join(part for part in parts if part)


@dataclass
class SourceResult:
    """Outcome of fetching one source. A failure never stops the rest of the run."""

    name: str
    jobs: list[Job] = field(default_factory=list)
    error: str | None = None
    skipped: bool = False
    skip_reason: str | None = None

    @property
    def ok(self) -> bool:
        return self.error is None and not self.skipped


@dataclass
class FilterDecision:
    """Hard-filter outcome for one job."""

    status: str  # match | review | reject
    reasons: list[str] = field(default_factory=list)
    location_status: str = "unknown"
    schedule_status: str = "unknown"
    schedule_label: str = "Schedule not listed"
    contract_type: str = "unknown"
    eligibility: str = "unknown"
    pay_currency: str = ""
    pay_hourly_usd: float | None = None
    pay_monthly_usd: float | None = None


@dataclass
class RankedJob:
    """A job that survived filtering, with a transparent score."""

    job: Job
    decision: FilterDecision
    score: int
    score_notes: list[str] = field(default_factory=list)
    llm_summary: str | None = None
    llm_fit: str | None = None
    hire_speed: int = 0
