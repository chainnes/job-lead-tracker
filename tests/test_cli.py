from job_lead_tracker.cli import main


def test_skip_if_no_secrets_exits_zero(monkeypatch, caplog):
    monkeypatch.delenv("GMAIL_ADDRESS", raising=False)
    monkeypatch.delenv("GMAIL_APP_PASSWORD", raising=False)
    monkeypatch.delenv("DIGEST_TO", raising=False)
    monkeypatch.setenv("EMAIL_PROVIDER", "gmail")
    code = main(["--skip-if-no-secrets"])
    assert code == 0
