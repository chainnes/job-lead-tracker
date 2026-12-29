"""HTTP helper with timeouts, polite delays, and 429 backoff."""

from __future__ import annotations

import logging
import time
from typing import Any

import requests

LOGGER = logging.getLogger(__name__)

USER_AGENT = (
    "JobLeadTracker/1.0 (personal daily digest; "
    "+https://github.com/chainnes/job-lead-tracker)"
)
DEFAULT_TIMEOUT = 30
DEFAULT_PAUSE_SECONDS = 1.0


class HttpError(RuntimeError):
    """Raised when a source request fails after retries."""


class HttpClient:
    def __init__(
        self,
        pause_seconds: float = DEFAULT_PAUSE_SECONDS,
        timeout: int = DEFAULT_TIMEOUT,
        session: requests.Session | None = None,
    ) -> None:
        self.pause_seconds = pause_seconds
        self.timeout = timeout
        self.session = session or requests.Session()
        self.session.headers.update(
            {
                "User-Agent": USER_AGENT,
                "Accept": "application/json, application/rss+xml, application/xml, text/xml, */*",
            }
        )
        self._last_request_at = 0.0

    def _wait_turn(self) -> None:
        elapsed = time.monotonic() - self._last_request_at
        remaining = self.pause_seconds - elapsed
        if remaining > 0:
            time.sleep(remaining)

    def request(
        self,
        method: str,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        params: dict[str, Any] | None = None,
        retries: int = 3,
    ) -> requests.Response:
        last_error: Exception | None = None
        for attempt in range(1, retries + 1):
            self._wait_turn()
            try:
                response = self.session.request(
                    method,
                    url,
                    headers=headers,
                    params=params,
                    timeout=self.timeout,
                )
            except requests.RequestException as exc:
                last_error = exc
                LOGGER.warning("Request error for %s (attempt %s/%s): %s", url, attempt, retries, exc)
                time.sleep(min(2**attempt, 8))
                continue
            finally:
                self._last_request_at = time.monotonic()

            if response.status_code == 429:
                retry_after = response.headers.get("Retry-After")
                wait_for = int(retry_after) if retry_after and retry_after.isdigit() else min(2**attempt, 30)
                LOGGER.warning("HTTP 429 from %s; waiting %s seconds", url, wait_for)
                time.sleep(wait_for)
                last_error = HttpError(f"HTTP 429 from {url}")
                continue
            if response.status_code >= 500:
                LOGGER.warning(
                    "HTTP %s from %s (attempt %s/%s)",
                    response.status_code,
                    url,
                    attempt,
                    retries,
                )
                last_error = HttpError(f"HTTP {response.status_code} from {url}")
                time.sleep(min(2**attempt, 8))
                continue
            return response
        raise HttpError(str(last_error) if last_error else f"Request failed for {url}")

    def get_json(self, url: str, **kwargs: Any) -> Any:
        response = self.request("GET", url, **kwargs)
        if response.status_code != 200:
            raise HttpError(f"HTTP {response.status_code} from {url}")
        try:
            return response.json()
        except ValueError as exc:
            raise HttpError(f"Invalid JSON from {url}") from exc

    def get_text(self, url: str, **kwargs: Any) -> str:
        response = self.request("GET", url, **kwargs)
        if response.status_code != 200:
            raise HttpError(f"HTTP {response.status_code} from {url}")
        if not response.text.strip():
            raise HttpError(f"Empty response from {url}")
        return response.text
