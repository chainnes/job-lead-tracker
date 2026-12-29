from datetime import UTC, datetime, timedelta
from pathlib import Path

from job_lead_tracker.dedupe import SeenStore, dedupe_run, identity_hash, source_hash
from job_lead_tracker.filters import evaluate_job
from job_lead_tracker.models import Job
from job_lead_tracker.ranking import rank_job

from tests.test_filters import make_job


def test_dedupe_run_drops_same_source_id_and_company_title(preferences):
    first = make_job(source_id="abc")
    duplicate_id = make_job(source_id="abc", title="AI Automation Specialist")
    duplicate_identity = make_job(source="jobicy", source_id="other")
    ranked = [
        rank_job(job, evaluate_job(job, preferences), preferences)
        for job in (first, duplicate_id, duplicate_identity)
    ]
    unique = dedupe_run(ranked)
    assert len(unique) == 1


def test_seen_store_round_trip(tmp_path: Path):
    path = tmp_path / "seen.json"
    store = SeenStore(path, retention_days=90)
    job = make_job()
    assert store.already_sent(job) is False
    store.mark_sent([job])
    store.save()

    reloaded = SeenStore(path, retention_days=90)
    assert reloaded.already_sent(job) is True
    assert source_hash(job) in reloaded.jobs
    assert identity_hash(job) in reloaded.jobs


def test_seen_store_prunes_old_hashes(tmp_path: Path):
    path = tmp_path / "seen.json"
    old = (datetime.now(tz=UTC) - timedelta(days=120)).replace(microsecond=0).isoformat()
    path.write_text(f'{{"version": 1, "jobs": {{"abc": "{old}"}}}}\n', encoding="utf-8")
    store = SeenStore(path, retention_days=90)
    assert store.jobs == {}


def test_hashes_ignore_title_punctuation():
    left = Job(source="a", source_id="1", title="AI Engineer!", company="Acme, Inc.", url="https://x")
    right = Job(source="b", source_id="2", title="AI Engineer", company="Acme Inc", url="https://y")
    assert identity_hash(left) == identity_hash(right)
