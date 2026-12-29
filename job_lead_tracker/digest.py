"""Render the HTML and plain-text digest. Job text is escaped before it is inserted."""

from __future__ import annotations

import html
from datetime import datetime
from typing import Any
from zoneinfo import ZoneInfo

from job_lead_tracker.models import RankedJob, SourceResult
from job_lead_tracker.textutil import format_salary

MANILA = ZoneInfo("Asia/Manila")


def render_digest(
    matches: list[RankedJob],
    review: list[RankedJob],
    source_results: list[SourceResult],
    generated_at: datetime | None = None,
) -> tuple[str, str, str]:
    generated_at = generated_at or datetime.now(tz=MANILA)
    local_stamp = generated_at.astimezone(MANILA).strftime("%A, %d %B %Y %H:%M PHT")
    subject = f"Job leads for {generated_at.astimezone(MANILA).strftime('%d %b %Y')}: {len(matches)} matches"
    html_body = _render_html(matches, review, source_results, local_stamp)
    text_body = _render_text(matches, review, source_results, local_stamp)
    return subject, html_body, text_body


def job_to_record(item: RankedJob) -> dict[str, Any]:
    job = item.job
    return {
        "id": f"{job.source}:{job.source_id}",
        "source": job.source,
        "source_id": job.source_id,
        "title": job.title,
        "company": job.company,
        "url": job.url,
        "location": job.location_text or "Location not listed",
        "employment_type": job.employment_type or "Not listed",
        "salary": format_salary(
            job.salary_min, job.salary_max, job.salary_currency, job.salary_period, job.salary_text
        ),
        "salary_currency": job.salary_currency,
        "schedule": item.decision.schedule_label,
        "status_bucket": item.decision.status,
        "score": item.score,
        "score_notes": item.score_notes,
        "reasons": item.decision.reasons,
        "excerpt": (job.excerpt or job.description)[:400],
        "attribution": job.attribution or job.source,
        "posted_at": job.posted_at.isoformat() if job.posted_at else None,
        "llm_summary": item.llm_summary,
        "llm_fit": item.llm_fit,
    }


def _render_html(
    matches: list[RankedJob],
    review: list[RankedJob],
    source_results: list[SourceResult],
    local_stamp: str,
) -> str:
    failures = [result for result in source_results if result.error]
    parts = [
        "<!DOCTYPE html>",
        '<html lang="en"><head><meta charset="utf-8">',
        "<title>Daily job leads</title></head>",
        '<body style="margin:0;padding:0;background:#f4f1ea;color:#1f2933;font-family:Georgia,serif;">',
        '<div style="max-width:720px;margin:0 auto;padding:24px 16px;">',
        '<h1 style="font-size:28px;margin:0 0 8px;">Daily job leads</h1>',
        f'<p style="margin:0 0 20px;color:#52606d;">{html.escape(local_stamp)}</p>',
        _section_html("Matches", matches, "#0f6e56"),
        _section_html("Needs review", review, "#b45309"),
        _failures_html(failures),
        '<p style="margin-top:28px;font-size:13px;color:#7b8794;">'
        "Check every listing before applying. Never pay a fee to apply. "
        "Sources are credited on each card and linked to the original posting."
        "</p>",
        "</div></body></html>",
    ]
    return "\n".join(parts)


def _section_html(title: str, jobs: list[RankedJob], accent: str) -> str:
    heading = (
        f'<h2 style="font-size:20px;border-bottom:2px solid {accent};padding-bottom:6px;">'
        f"{html.escape(title)} ({len(jobs)})</h2>"
    )
    if not jobs:
        return heading + '<p style="color:#52606d;">No jobs in this section today.</p>'
    cards = [_card_html(item, accent) for item in jobs]
    return heading + "\n".join(cards)


def _card_html(item: RankedJob, accent: str) -> str:
    job = item.job
    salary = format_salary(
        job.salary_min, job.salary_max, job.salary_currency, job.salary_period, job.salary_text
    )
    url = _safe_url(job.url)
    summary = item.llm_summary or (job.excerpt or job.description)[:280]
    reasons = "; ".join(item.decision.reasons)
    return f"""
<article style="background:#fff;border:1px solid #e4e7eb;border-left:4px solid {accent};
padding:16px;margin:12px 0;border-radius:8px;">
  <h3 style="margin:0 0 6px;font-size:18px;">{html.escape(job.title)}</h3>
  <p style="margin:0 0 8px;"><strong>{html.escape(job.company)}</strong>
     · {html.escape(job.location_text or "Location not listed")}</p>
  <p style="margin:0 0 8px;font-size:14px;color:#3e4c59;">
    {html.escape(job.employment_type or "Employment type not listed")}
    · {html.escape(salary)}
    · {html.escape(item.decision.schedule_label)}
  </p>
  <p style="margin:0 0 8px;">{html.escape(summary)}</p>
  <p style="margin:0 0 8px;font-size:13px;color:#52606d;">
    Score {item.score}. {html.escape(reasons)}
  </p>
  <p style="margin:0;font-size:14px;">
    Source: {html.escape(job.attribution or job.source)}
    · <a href="{html.escape(url)}" style="color:#0f6e56;">Open listing</a>
  </p>
</article>
"""


def _failures_html(failures: list[SourceResult]) -> str:
    if not failures:
        return ""
    items = "".join(
        f"<li>{html.escape(result.name)}: {html.escape(result.error or 'unknown error')}</li>"
        for result in failures
    )
    return (
        '<h2 style="font-size:18px;margin-top:28px;">Sources that failed today</h2>'
        f"<ul>{items}</ul>"
        "<p>The rest of the digest still ran.</p>"
    )


def _render_text(
    matches: list[RankedJob],
    review: list[RankedJob],
    source_results: list[SourceResult],
    local_stamp: str,
) -> str:
    lines = [f"Daily job leads — {local_stamp}", ""]
    lines.extend(_section_text("Matches", matches))
    lines.extend(_section_text("Needs review", review))
    failures = [result for result in source_results if result.error]
    if failures:
        lines.append("Sources that failed today:")
        for result in failures:
            lines.append(f"- {result.name}: {result.error}")
    return "\n".join(lines)


def _section_text(title: str, jobs: list[RankedJob]) -> list[str]:
    lines = [f"{title} ({len(jobs)})", "-" * 24]
    if not jobs:
        lines.append("No jobs in this section today.")
        lines.append("")
        return lines
    for item in jobs:
        job = item.job
        salary = format_salary(
            job.salary_min, job.salary_max, job.salary_currency, job.salary_period, job.salary_text
        )
        lines.append(f"{job.title} — {job.company}")
        lines.append(f"{job.location_text or 'Location not listed'} | {salary}")
        lines.append(f"{item.decision.schedule_label} | score {item.score}")
        lines.append(job.url)
        lines.append("")
    return lines


def _safe_url(url: str) -> str:
    cleaned = (url or "").strip()
    if cleaned.startswith("https://") or cleaned.startswith("http://"):
        return cleaned
    return "#"
