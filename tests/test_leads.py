from datetime import UTC, datetime, timedelta

from job_lead_tracker.leads import merge_leads

NOW = datetime(2026, 12, 29, tzinfo=UTC)


def lead(lead_id, title="AI Engineer", **extra):
    return {"id": lead_id, "title": title, "company": "Acme", "score": 10, **extra}


def test_earlier_leads_survive_an_empty_day():
    first = merge_leads({}, {"matches": [lead("a:1")], "review": []}, now=NOW)
    second = merge_leads(first, {"matches": [], "review": []}, now=NOW + timedelta(days=1))
    assert [item["id"] for item in second["matches"]] == ["a:1"]


def test_known_lead_keeps_its_id_date_and_summary():
    first = merge_leads({}, {"matches": [lead("a:1", llm_summary="Good fit")]}, now=NOW)
    second = merge_leads(first, {"review": [lead("b:9")]}, now=NOW + timedelta(days=2))
    assert second["matches"] == []
    kept = second["review"][0]
    assert kept["id"] == "a:1"
    assert kept["collected_at"] == NOW.isoformat()
    assert kept["llm_summary"] == "Good fit"


def test_old_and_excess_leads_are_pruned():
    old = {"generated_at": (NOW - timedelta(days=100)).isoformat(), "matches": [lead("old")]}
    current = {"matches": [lead("n1", "One", score=5), lead("n2", "Two", score=50)]}
    merged = merge_leads(old, current, now=NOW, retention_days=90, max_leads=1)
    assert [item["id"] for item in merged["matches"]] == ["n2"]
