from datetime import UTC, datetime

from job_lead_tracker.leads import merge_leads

NOW = datetime(2026, 12, 31, tzinfo=UTC)


def lead(lead_id, score=10):
    return {"id": lead_id, "title": "AI Automation Engineer", "company": "Acme", "score": score}


def test_only_current_leads_are_kept():
    previous = {"generated_at": "2026-12-30T00:00:00+00:00", "matches": [lead("gone"), lead("still")]}
    merged = merge_leads(previous, {"matches": [lead("still"), lead("new")], "review": []}, now=NOW)
    ids = {item["id"] for item in merged["matches"]}
    assert ids == {"still", "new"}


def test_first_seen_date_is_preserved():
    previous = {"matches": [dict(lead("a"), collected_at="2026-12-20T00:00:00+00:00")]}
    merged = merge_leads(previous, {"matches": [lead("a")]}, now=NOW)
    assert merged["matches"][0]["collected_at"] == "2026-12-20T00:00:00+00:00"


def test_max_leads_keeps_highest_scores():
    current = {"matches": [lead("low", 5), lead("high", 90)], "review": [lead("mid", 50)]}
    merged = merge_leads({}, current, now=NOW, max_leads=2)
    kept = [item["id"] for item in merged["matches"] + merged["review"]]
    assert kept == ["high", "mid"]
