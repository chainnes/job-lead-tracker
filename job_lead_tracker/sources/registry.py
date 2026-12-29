"""Run every enabled source and keep going when one of them fails."""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from job_lead_tracker.http import HttpClient
from job_lead_tracker.models import Job, SourceResult
from job_lead_tracker.sources.arbeitnow import fetch_arbeitnow
from job_lead_tracker.sources.ats import fetch_company_boards
from job_lead_tracker.sources.himalayas import fetch_himalayas
from job_lead_tracker.sources.jobicy import fetch_jobicy
from job_lead_tracker.sources.reliefweb import fetch_reliefweb
from job_lead_tracker.sources.remoteok import fetch_remoteok
from job_lead_tracker.sources.remotive import fetch_remotive
from job_lead_tracker.sources.weworkremotely import fetch_weworkremotely
from job_lead_tracker.sources.working_nomads import fetch_working_nomads

LOGGER = logging.getLogger(__name__)

DISABLED_SOURCES = {
    "reliefweb_api": "ReliefWeb API needs a pre-approved app name.",
    "jobspy": "JobSpy scrapes sites whose terms prohibit automated access.",
    "onlinejobs_ph": "OnlineJobs.ph terms prohibit automated access without permission.",
    "climatebase": "Climatebase has no verified public API and blocked automated requests.",
    "linkedin": "LinkedIn terms prohibit scraping.",
}


def fetch_all_sources(
    preferences: dict[str, Any],
    client: HttpClient,
    himalayas_api_key: str = "",
) -> list[SourceResult]:
    sources_cfg = preferences.get("sources") or {}
    queries = [str(item) for item in (preferences.get("search_queries") or [])]
    results: list[SourceResult] = []

    fetchers: list[tuple[str, Callable[[], list[Job]]]] = []
    if sources_cfg.get("himalayas", True):
        fetchers.append(
            ("himalayas", lambda: fetch_himalayas(client, queries, api_key=himalayas_api_key))
        )
    if sources_cfg.get("jobicy", True):
        fetchers.append(("jobicy", lambda: fetch_jobicy(client, queries)))
    if sources_cfg.get("remoteok", True):
        fetchers.append(("remoteok", lambda: fetch_remoteok(client)))
    if sources_cfg.get("remotive", True):
        fetchers.append(("remotive", lambda: fetch_remotive(client)))
    if sources_cfg.get("we_work_remotely", True):
        fetchers.append(("we_work_remotely", lambda: fetch_weworkremotely(client)))
    if sources_cfg.get("working_nomads", True):
        fetchers.append(("working_nomads", lambda: fetch_working_nomads(client)))
    if sources_cfg.get("reliefweb_rss", True):
        fetchers.append(("reliefweb_rss", lambda: fetch_reliefweb(client)))
    if sources_cfg.get("arbeitnow", False):
        fetchers.append(("arbeitnow", lambda: fetch_arbeitnow(client)))
    if sources_cfg.get("company_boards", True):
        boards = preferences.get("company_boards") or {}
        fetchers.append(("company_boards", lambda: fetch_company_boards(client, boards)))

    for name, reason in DISABLED_SOURCES.items():
        if sources_cfg.get(name):
            LOGGER.warning("Ignoring enabled restricted source %s: %s", name, reason)
        results.append(SourceResult(name=name, skipped=True, skip_reason=reason))

    for name, fetcher in fetchers:
        try:
            jobs = fetcher()
            LOGGER.info("Fetched %s jobs from %s", len(jobs), name)
            results.append(SourceResult(name=name, jobs=jobs))
        except Exception as exc:  # noqa: BLE001 - a single source must never abort the digest
            LOGGER.exception("Source %s failed: %s", name, exc)
            results.append(SourceResult(name=name, error=str(exc)))
    return results
