from datetime import UTC, datetime

from job_lead_tracker.filters import evaluate_job
from job_lead_tracker.models import Job
from job_lead_tracker.ranking import rank_job
from job_lead_tracker.schedule import classify_schedule


def make_job(**overrides) -> Job:
    data = dict(
        source="himalayas",
        source_id="1",
        title="AI Automation Specialist",
        company="FreeUp",
        url="https://example.com/job/1",
        location_text="Philippines",
        is_remote=True,
        employment_type="Full Time",
        salary_currency="USD",
        salary_min=1800,
        salary_max=2200,
        description="Remote role. Flexible hours. Applicants in the Philippines.",
        excerpt="Flexible hours.",
        posted_at=datetime.now(tz=UTC),
        attribution="Himalayas",
    )
    data.update(overrides)
    return Job(**data)


def test_matching_job_is_accepted(preferences):
    decision = evaluate_job(make_job(), preferences)
    assert decision.status == "match"


def test_exclusion_beats_inclusion(preferences):
    decision = evaluate_job(make_job(title="Junior AI Automation Specialist"), preferences)
    assert decision.status == "reject"
    assert "Junior" in decision.reasons[0]


def test_generic_software_engineer_is_excluded(preferences):
    decision = evaluate_job(make_job(title="Software Engineer"), preferences)
    assert decision.status == "reject"


def test_us_only_location_is_rejected(preferences):
    decision = evaluate_job(make_job(location_text="US Only"), preferences)
    assert decision.status == "reject"


def test_unknown_location_goes_to_review(preferences):
    decision = evaluate_job(make_job(location_text="", description="Remote role. Flexible hours."), preferences)
    assert decision.status == "review"


def test_hybrid_is_rejected(preferences):
    decision = evaluate_job(make_job(is_remote=False, location_text="Hybrid Manila"), preferences)
    assert decision.status == "reject"


def test_late_us_hours_are_rejected(preferences):
    job = make_job(description="Remote. Shift starts at 9:00 AM EST.", excerpt="")
    status, _label = classify_schedule(job, preferences)
    assert status in {"too_late", "overnight"}
    decision = evaluate_job(job, preferences)
    assert decision.status == "reject"


def test_pht_morning_start_is_confirmed(preferences):
    job = make_job(description="Remote. Shift starts at 9:00 AM PHT.", excerpt="Start 9:00 AM PHT")
    status, label = classify_schedule(job, preferences)
    assert status == "confirmed"
    assert "PHT" in label


def test_usd_ranks_above_php(preferences):
    usd = make_job(source_id="usd", salary_currency="USD")
    php = make_job(source_id="php", salary_currency="PHP", salary_min=40000, salary_max=50000)
    usd_rank = rank_job(usd, evaluate_job(usd, preferences), preferences)
    php_rank = rank_job(php, evaluate_job(php, preferences), preferences)
    assert usd_rank.score > php_rank.score


def test_core_duty_labeling_is_rejected(preferences):
    job = make_job(
        description="You will label data every day. Your primary duties are data labeling and RLHF.",
        excerpt="data labeling",
    )
    decision = evaluate_job(job, preferences)
    assert decision.status == "reject"
