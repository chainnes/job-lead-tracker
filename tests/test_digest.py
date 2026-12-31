from job_lead_tracker.digest import render_digest
from job_lead_tracker.filters import evaluate_job
from job_lead_tracker.models import SourceResult
from job_lead_tracker.ranking import rank_job

from tests.test_filters import make_job


def test_digest_escapes_html_and_includes_sections(preferences):
    job = make_job(title="AI Automation Specialist", company="Evil <script>alert(1)</script>")
    ranked = rank_job(job, evaluate_job(job, preferences), preferences)
    review_job = make_job(source_id="2", location_text="", description="Remote. Flexible hours.")
    review = rank_job(review_job, evaluate_job(review_job, preferences), preferences)
    sources = [
        SourceResult(name="himalayas", jobs=[job]),
        SourceResult(name="reliefweb_rss", error="HTTP 202 from ReliefWeb"),
    ]
    subject, html, text = render_digest([ranked], [review], sources)
    assert "Job leads" in subject
    assert "Matches" in html
    assert "Needs review" in html
    assert "<script>" not in html
    assert "Evil &lt;script&gt;" in html
    assert "reliefweb_rss" in html
    assert "Open listing" in html
    assert "job-lead-tracker.pages.dev" in html
    assert "AI Automation Specialist" in text


def test_digest_handles_empty_sections():
    _subject, html, text = render_digest([], [], [])
    assert "No jobs in this section today." in html
    assert "Matches (0)" in text
