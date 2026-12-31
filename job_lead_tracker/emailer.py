"""Send the digest through Gmail SMTP, or Resend when explicitly selected."""

from __future__ import annotations

import logging
import smtplib
from email.message import EmailMessage

import requests

from job_lead_tracker.config import RuntimeSettings

LOGGER = logging.getLogger(__name__)


class EmailError(RuntimeError):
    """Raised when the digest cannot be delivered."""


def send_digest(
    settings: RuntimeSettings,
    subject: str,
    html_body: str,
    text_body: str,
) -> None:
    if settings.email_provider == "resend":
        _send_resend(settings, subject, html_body, text_body)
        return
    _send_gmail(settings, subject, html_body, text_body)


def _send_gmail(
    settings: RuntimeSettings,
    subject: str,
    html_body: str,
    text_body: str,
) -> None:
    if not settings.gmail_ready or not settings.digest_to:
        raise EmailError("Gmail secrets are missing. Set GMAIL_ADDRESS and GMAIL_APP_PASSWORD.")
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = settings.gmail_address
    message["To"] = settings.digest_to
    message.set_content(text_body)
    message.add_alternative(html_body, subtype="html")
    LOGGER.info("Sending digest through Gmail SMTP to %s", settings.digest_to)
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=30) as smtp:
            smtp.login(settings.gmail_address, settings.gmail_app_password)
            smtp.send_message(message)
    except smtplib.SMTPException as exc:
        raise EmailError(f"Gmail SMTP failed: {exc}") from exc
    LOGGER.info("Digest sent through Gmail SMTP")


def _send_resend(
    settings: RuntimeSettings,
    subject: str,
    html_body: str,
    text_body: str,
) -> None:
    if not settings.resend_ready:
        raise EmailError("Resend is selected but RESEND_API_KEY or the recipient is missing.")
    # Without a verified domain, Resend only delivers from this sender to the account owner.
    sender = settings.resend_from or "Job Leads <onboarding@resend.dev>"
    recipient = settings.digest_to or "charlenecordero28@gmail.com"
    LOGGER.info("Sending digest through Resend to %s", recipient)
    response = requests.post(
        "https://api.resend.com/emails",
        headers={
            "Authorization": f"Bearer {settings.resend_api_key}",
            "Content-Type": "application/json",
        },
        json={
            "from": sender,
            "to": [recipient],
            "subject": subject,
            "html": html_body,
            "text": text_body,
        },
        timeout=30,
    )
    if response.status_code >= 300:
        raise EmailError(f"Resend failed with HTTP {response.status_code}")
    LOGGER.info("Digest sent through Resend")
