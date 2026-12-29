import json

import feedparser
from job_lead_tracker.sources.arbeitnow import normalize_arbeitnow_job
from job_lead_tracker.sources.ats import (
    normalize_ashby_job,
    normalize_greenhouse_job,
    normalize_lever_job,
    normalize_smartrecruiters_job,
    normalize_workable_job,
)
from job_lead_tracker.sources.himalayas import normalize_himalayas_job
from job_lead_tracker.sources.jobicy import normalize_jobicy_job
from job_lead_tracker.sources.reliefweb import normalize_reliefweb_entry
from job_lead_tracker.sources.remoteok import normalize_remoteok_job
from job_lead_tracker.sources.remotive import normalize_remotive_job
from job_lead_tracker.sources.weworkremotely import normalize_wwr_entry
from job_lead_tracker.sources.working_nomads import normalize_working_nomads_job


def test_himalayas_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "himalayas.json").read_text())["jobs"][0]
    job = normalize_himalayas_job(raw)
    assert job.source == "himalayas"
    assert job.title == "AI Automation Specialist"
    assert job.location_text == "Philippines"
    assert job.salary_currency == "USD"
    assert job.is_remote is True
    assert "himalayas.app" in job.url


def test_himalayas_empty_restrictions_mean_worldwide():
    job = normalize_himalayas_job(
        {
            "title": "AI Engineer",
            "companyName": "Globex",
            "locationRestrictions": [],
            "guid": "g1",
            "applicationLink": "https://himalayas.app/jobs/g1",
        }
    )
    assert job.location_text == "Worldwide"


def test_jobicy_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "jobicy.json").read_text())["jobs"][0]
    job = normalize_jobicy_job(raw)
    assert job.source_id == "172879"
    assert job.salary_currency == "USD"
    assert "APAC" in job.location_text
    assert job.employment_type == "Full-Time"


def test_remoteok_skips_legal_notice_shape(fixtures_dir):
    payload = json.loads((fixtures_dir / "remoteok.json").read_text())
    job = normalize_remoteok_job(payload[1])
    assert job.title == "GIS Specialist"
    assert job.salary_currency == "USD"
    assert job.location_text == "Worldwide"


def test_remotive_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "remotive.json").read_text())["jobs"][0]
    job = normalize_remotive_job(raw)
    assert job.salary_min == 75000
    assert job.salary_currency == "USD"
    assert job.location_text == "Worldwide"


def test_wwr_normalizer(fixtures_dir):
    parsed = feedparser.parse((fixtures_dir / "wwr.rss").read_text())
    job = normalize_wwr_entry(parsed.entries[0])
    assert job.company == "MapLab"
    assert job.title == "GIS & Remote Sensing Specialist"
    assert "Anywhere in the World" in job.location_text


def test_working_nomads_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "working_nomads.json").read_text())[0]
    job = normalize_working_nomads_job(raw)
    assert job.company == "Nomad Labs"
    assert "Philippines" in job.location_text


def test_reliefweb_normalizer(fixtures_dir):
    parsed = feedparser.parse((fixtures_dir / "reliefweb.rss").read_text())
    job = normalize_reliefweb_entry(parsed.entries[0])
    assert job.company == "Example NGO"
    assert job.title == "Remote Sensing Specialist"
    assert job.is_remote is True


def test_greenhouse_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "greenhouse.json").read_text())["jobs"][0]
    job = normalize_greenhouse_job(raw, "example")
    assert job.is_remote is True
    assert "Philippines" in job.location_text


def test_lever_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "lever.json").read_text())[0]
    job = normalize_lever_job(raw, "example")
    assert job.is_remote is True
    assert job.salary_currency == "AUD"


def test_ashby_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "ashby.json").read_text())["jobs"][0]
    job = normalize_ashby_job(raw, "example")
    assert job.salary_min == 120000
    assert job.is_remote is True


def test_workable_normalizer(fixtures_dir):
    payload = json.loads((fixtures_dir / "workable.json").read_text())
    job = normalize_workable_job(payload["jobs"][0], payload["name"])
    assert job.company == "Hugging Face"
    assert job.is_remote is True


def test_smartrecruiters_normalizer(fixtures_dir):
    raw = json.loads((fixtures_dir / "smartrecruiters.json").read_text())["content"][0]
    job = normalize_smartrecruiters_job(raw, "Example")
    assert job.is_remote is True
    assert "Philippines" in job.location_text


def test_arbeitnow_normalizer():
    job = normalize_arbeitnow_job(
        {
            "slug": "remote-ai",
            "title": "AI Engineer",
            "company_name": "Euro Co",
            "url": "https://www.arbeitnow.com/jobs/remote-ai",
            "location": "Berlin",
            "remote": True,
            "job_types": ["full-time"],
            "description": "Remote",
            "created_at": 1797449482,
            "tags": ["ai"],
        }
    )
    assert job.is_remote is True
    assert job.source == "arbeitnow"
