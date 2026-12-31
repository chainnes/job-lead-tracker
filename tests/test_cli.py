from job_lead_tracker import cli


def test_missing_email_secrets_still_collect_leads(monkeypatch):
    for name in ("GMAIL_ADDRESS", "GMAIL_APP_PASSWORD", "DIGEST_TO", "RESEND_API_KEY", "EMAIL_PROVIDER"):
        monkeypatch.delenv(name, raising=False)
    calls = {}

    def fake_pipeline(**kwargs):
        calls.update(kwargs)
        return cli_result()

    monkeypatch.setattr(cli, "run_pipeline", fake_pipeline)
    assert cli.main(["--skip-if-no-secrets"]) == 0
    assert calls["skip_if_no_secrets"] is True
    assert calls["dry_run"] is False


def cli_result():
    from pathlib import Path

    from job_lead_tracker.pipeline import RunResult

    return RunResult([], [], [], "s", "", "", False, True, Path("data/leads.json"), None)


def test_resend_is_primary_when_key_is_set(monkeypatch):
    from job_lead_tracker.config import load_runtime_settings

    monkeypatch.setenv("RESEND_API_KEY", "re_test")
    monkeypatch.delenv("EMAIL_PROVIDER", raising=False)
    monkeypatch.delenv("DIGEST_TO", raising=False)
    settings = load_runtime_settings()
    assert settings.email_provider == "resend"
    assert settings.can_send
