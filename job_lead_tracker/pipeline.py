"""End-to-end daily run: fetch, filter, rank, dedupe, digest, send, then save history."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from job_lead_tracker.config import ROOT, RuntimeSettings, load_preferences, load_runtime_settings
from job_lead_tracker.dedupe import SeenStore, dedupe_run
from job_lead_tracker.digest import job_to_record, render_digest
from job_lead_tracker.emailer import send_digest
from job_lead_tracker.filters import evaluate_job
from job_lead_tracker.http import HttpClient
from job_lead_tracker.llm import annotate_jobs
from job_lead_tracker.models import RankedJob, SourceResult
from job_lead_tracker.ranking import rank_job, sort_ranked
from job_lead_tracker.sources.registry import fetch_all_sources

LOGGER = logging.getLogger(__name__)


@dataclass
class RunResult:
    matches: list[RankedJob]
    review: list[RankedJob]
    source_results: list[SourceResult]
    subject: str
    html: str
    text: str
    sent: bool
    skipped_send: bool
    leads_path: Path
    digest_path: Path | None


def run_pipeline(
    *,
    dry_run: bool = False,
    config_path: Path | None = None,
    output_dir: Path | None = None,
    skip_if_no_secrets: bool = False,
    preferences: dict[str, Any] | None = None,
    settings: RuntimeSettings | None = None,
    client: HttpClient | None = None,
    source_results: list[SourceResult] | None = None,
) -> RunResult:
    preferences = preferences or load_preferences(config_path)
    settings = settings or load_runtime_settings()
    digest_cfg = preferences.get("digest") or {}
    output_dir = output_dir or (ROOT / "output")
    output_dir.mkdir(parents=True, exist_ok=True)

    if source_results is None:
        client = client or HttpClient()
        source_results = fetch_all_sources(
            preferences, client, himalayas_api_key=settings.himalayas_api_key
        )

    jobs = []
    for result in source_results:
        jobs.extend(result.jobs)
    LOGGER.info("Collected %s raw jobs from %s source results", len(jobs), len(source_results))

    matches: list[RankedJob] = []
    review: list[RankedJob] = []
    for job in jobs:
        if not job.title or not job.url:
            continue
        decision = evaluate_job(job, preferences)
        if decision.status == "reject":
            continue
        ranked = rank_job(job, decision, preferences)
        if decision.status == "match":
            matches.append(ranked)
        else:
            review.append(ranked)

    matches = sort_ranked(dedupe_run(matches))
    review = sort_ranked(dedupe_run(review))

    storage_path = ROOT / str(digest_cfg.get("storage_path") or "data/seen.json")
    store = SeenStore(storage_path, retention_days=int(digest_cfg.get("dedupe_retention_days") or 90))
    matches = [item for item in matches if not store.already_sent(item.job)]
    review = [item for item in review if not store.already_sent(item.job)]

    max_jobs = int(digest_cfg.get("max_jobs_per_email") or 30)
    overflow_matches = matches[max_jobs:]
    matches = matches[:max_jobs]
    remaining = max(0, max_jobs - len(matches))
    review = review[:remaining]
    if overflow_matches:
        LOGGER.info("%s extra matches will wait for a later digest", len(overflow_matches))

    annotate_jobs(matches + review, preferences, settings)

    subject, html_body, text_body = render_digest(matches, review, source_results)
    digest_path = output_dir / "digest.html"
    digest_path.write_text(html_body, encoding="utf-8")
    (output_dir / "digest.txt").write_text(text_body, encoding="utf-8")
    leads_path = _write_leads(matches, review, source_results)
    LOGGER.info("Wrote digest to %s and leads to %s", digest_path, leads_path)

    sent = False
    skipped_send = False
    send_when_empty = bool(digest_cfg.get("send_when_empty", False))
    has_jobs = bool(matches or review)

    if dry_run:
        LOGGER.info("Dry run: digest saved, email not sent, history not changed.")
        print(text_body)
        return RunResult(
            matches, review, source_results, subject, html_body, text_body, False, True, leads_path, digest_path
        )

    if not has_jobs and not send_when_empty:
        LOGGER.info("No new jobs today and send_when_empty is false. Skipping email.")
        skipped_send = True
    elif not settings.can_send:
        message = (
            "Email secrets are not set. Skipping send. "
            "Add GMAIL_ADDRESS and GMAIL_APP_PASSWORD (DIGEST_TO is optional)."
        )
        if skip_if_no_secrets:
            LOGGER.warning(message)
            skipped_send = True
        else:
            raise RuntimeError(message)
    else:
        send_digest(settings, subject, html_body, text_body)
        sent = True
        store.mark_sent([item.job for item in matches + review])
        store.save()
        _write_leads(matches, review, source_results, emailed=True)
        LOGGER.info("Saved sent-job hashes to %s", storage_path)

    return RunResult(
        matches, review, source_results, subject, html_body, text_body, sent, skipped_send, leads_path, digest_path
    )


def _write_leads(
    matches: list[RankedJob],
    review: list[RankedJob],
    source_results: list[SourceResult],
    emailed: bool = False,
) -> Path:
    payload = {
        "generated_at": datetime.now(tz=UTC).replace(microsecond=0).isoformat(),
        "emailed": emailed,
        "matches": [job_to_record(item) for item in matches],
        "review": [job_to_record(item) for item in review],
        "sources": [
            {
                "name": result.name,
                "count": len(result.jobs),
                "error": result.error,
                "skipped": result.skipped,
                "skip_reason": result.skip_reason,
            }
            for result in source_results
        ],
    }
    path = ROOT / "data" / "leads.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    web_copy = ROOT / "web" / "data" / "leads.json"
    if web_copy.parent.exists() or (ROOT / "web").exists():
        web_copy.parent.mkdir(parents=True, exist_ok=True)
        web_copy.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return path
