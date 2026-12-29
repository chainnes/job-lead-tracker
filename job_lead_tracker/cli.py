"""Command-line entry point for the daily digest."""

from __future__ import annotations

import argparse
import logging
import sys
from pathlib import Path

from job_lead_tracker.config import DEFAULT_CONFIG, load_runtime_settings
from job_lead_tracker.pipeline import run_pipeline


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Fetch remote job leads and email one digest.")
    parser.add_argument("--dry-run", action="store_true", help="Save the digest without sending email.")
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG, help="Path to preferences.yaml")
    parser.add_argument("--output-dir", type=Path, default=None, help="Directory for digest HTML")
    parser.add_argument(
        "--skip-if-no-secrets",
        action="store_true",
        help="Exit 0 when email secrets are missing. Used by the scheduled workflow.",
    )
    parser.add_argument("--verbose", action="store_true", help="Print debug logs.")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    settings = load_runtime_settings()
    if args.skip_if_no_secrets and not args.dry_run and not settings.can_send:
        logging.warning(
            "Gmail secrets are not set yet (need GMAIL_ADDRESS and GMAIL_APP_PASSWORD). "
            "Skipping this run so the workflow stays green. "
            "Add the secrets, then trigger Daily job digest from the Actions tab."
        )
        return 0
    try:
        result = run_pipeline(
            dry_run=args.dry_run,
            config_path=args.config,
            output_dir=args.output_dir,
            skip_if_no_secrets=args.skip_if_no_secrets,
            settings=settings,
        )
    except Exception:
        logging.exception("Job digest run failed")
        return 1
    logging.info(
        "Finished: %s matches, %s needs review, sent=%s",
        len(result.matches),
        len(result.review),
        result.sent,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
