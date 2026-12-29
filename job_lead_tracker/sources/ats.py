"""Optional company career-board fetchers for Greenhouse, Lever, Ashby, Workable, and SmartRecruiters."""

from __future__ import annotations

import logging
from typing import Any
from urllib.parse import quote

from job_lead_tracker.http import HttpClient, HttpError
from job_lead_tracker.models import Job
from job_lead_tracker.sources.common import join_location, make_job
from job_lead_tracker.textutil import parse_datetime, parse_salary_text, strip_html

LOGGER = logging.getLogger(__name__)


def fetch_company_boards(client: HttpClient, boards: dict[str, list[str]]) -> list[Job]:
    jobs: list[Job] = []
    fetchers = {
        "greenhouse": fetch_greenhouse,
        "lever": fetch_lever,
        "ashby": fetch_ashby,
        "workable": fetch_workable,
        "smartrecruiters": fetch_smartrecruiters,
    }
    for ats_name, slugs in (boards or {}).items():
        fetcher = fetchers.get(ats_name)
        if not fetcher:
            LOGGER.warning("Unknown company board type: %s", ats_name)
            continue
        for slug in slugs or []:
            slug = str(slug).strip()
            if not slug:
                continue
            try:
                fetched = fetcher(client, slug)
                LOGGER.info("%s/%s returned %s jobs", ats_name, slug, len(fetched))
                jobs.extend(fetched)
            except (HttpError, ValueError, KeyError) as exc:
                LOGGER.warning("Company board %s/%s failed: %s", ats_name, slug, exc)
    return jobs


def fetch_greenhouse(client: HttpClient, board: str) -> list[Job]:
    url = f"https://boards-api.greenhouse.io/v1/boards/{quote(board)}/jobs"
    payload = client.get_json(url, params={"content": "true"})
    raw_jobs = payload.get("jobs") or []
    return [normalize_greenhouse_job(raw, board) for raw in raw_jobs]


def normalize_greenhouse_job(raw: dict[str, Any], board: str = "") -> Job:
    location = ""
    if isinstance(raw.get("location"), dict):
        location = str(raw["location"].get("name") or "")
    else:
        location = str(raw.get("location") or "")
    offices = []
    for office in raw.get("offices") or []:
        if isinstance(office, dict) and office.get("name"):
            offices.append(str(office["name"]))
    location_text = join_location([location, *offices])
    content = str(raw.get("content") or "")
    remote = None
    lowered = location_text.lower()
    if "remote" in lowered:
        remote = True
    elif any(token in lowered for token in ("hybrid", "on-site", "onsite", "office")):
        remote = False
    company = str(raw.get("company_name") or board or "Unknown company")
    return make_job(
        source="greenhouse",
        source_id=f"{board}:{raw.get('id')}",
        title=str(raw.get("title") or "").strip(),
        company=company,
        url=str(raw.get("absolute_url") or ""),
        location_text=location_text,
        is_remote=remote,
        description=content,
        posted_at=parse_datetime(raw.get("first_published") or raw.get("updated_at")),
        attribution="Greenhouse",
        extra={"board": board},
    )


def fetch_lever(client: HttpClient, site: str) -> list[Job]:
    url = f"https://api.lever.co/v0/postings/{quote(site)}"
    payload = client.get_json(url, params={"mode": "json", "limit": 100})
    if not isinstance(payload, list):
        raise ValueError("Lever API did not return a list")
    return [normalize_lever_job(raw, site) for raw in payload]


def normalize_lever_job(raw: dict[str, Any], site: str = "") -> Job:
    categories = raw.get("categories") or {}
    locations = categories.get("allLocations") or []
    location_text = join_location(
        [str(categories.get("location") or ""), *[str(item) for item in locations], str(raw.get("country") or "")]
    )
    workplace = str(raw.get("workplaceType") or "").lower()
    remote = None
    if workplace == "remote":
        remote = True
    elif workplace in {"hybrid", "on-site", "onsite"}:
        remote = False
    salary = raw.get("salaryRange") or {}
    description = " ".join(
        str(raw.get(key) or "")
        for key in ("descriptionPlain", "description", "additionalPlain", "openingPlain")
    )
    return make_job(
        source="lever",
        source_id=f"{site}:{raw.get('id')}",
        title=str(raw.get("text") or "").strip(),
        company=site or "Unknown company",
        url=str(raw.get("hostedUrl") or raw.get("applyUrl") or ""),
        location_text=location_text,
        is_remote=remote,
        employment_type=str(categories.get("commitment") or ""),
        salary_min=_as_float(salary.get("min")),
        salary_max=_as_float(salary.get("max")),
        salary_currency=(str(salary.get("currency")).upper() if salary.get("currency") else None),
        salary_period=str(salary.get("interval") or "") or None,
        description=description,
        posted_at=parse_datetime(raw.get("createdAt")),
        attribution="Lever",
        extra={"board": site, "workplace": workplace},
    )


def fetch_ashby(client: HttpClient, board: str) -> list[Job]:
    url = f"https://api.ashbyhq.com/posting-api/job-board/{quote(board)}"
    payload = client.get_json(url, params={"includeCompensation": "true"})
    raw_jobs = payload.get("jobs") or []
    jobs = []
    for raw in raw_jobs:
        if raw.get("isListed") is False:
            continue
        jobs.append(normalize_ashby_job(raw, board))
    return jobs


def normalize_ashby_job(raw: dict[str, Any], board: str = "") -> Job:
    locations = [str(raw.get("location") or "")]
    for item in raw.get("secondaryLocations") or []:
        if isinstance(item, dict) and item.get("location"):
            locations.append(str(item["location"]))
    address = raw.get("address") or {}
    postal = address.get("postalAddress") or {}
    if postal.get("addressCountry"):
        locations.append(str(postal["addressCountry"]))
    workplace = str(raw.get("workplaceType") or "")
    remote = raw.get("isRemote")
    if remote is None:
        if workplace.lower() == "remote":
            remote = True
        elif workplace.lower() in {"hybrid", "onsite", "on-site"}:
            remote = False
    compensation = raw.get("compensation") or {}
    salary_min = salary_max = None
    currency = None
    period = None
    salary_text = str(compensation.get("compensationTierSummary") or compensation.get("scrapeableCompensationSalarySummary") or "")
    for component in compensation.get("summaryComponents") or []:
        if str(component.get("compensationType") or "").lower() == "salary":
            salary_min = _as_float(component.get("minValue"))
            salary_max = _as_float(component.get("maxValue"))
            currency = str(component.get("currencyCode") or "") or None
            period = str(component.get("interval") or "") or None
            break
    if salary_min is None and salary_text:
        salary_min, salary_max, parsed_currency = parse_salary_text(salary_text)
        currency = currency or parsed_currency
    return make_job(
        source="ashby",
        source_id=f"{board}:{raw.get('id')}",
        title=str(raw.get("title") or "").strip(),
        company=board or "Unknown company",
        url=str(raw.get("jobUrl") or raw.get("applyUrl") or ""),
        location_text=join_location(locations),
        is_remote=bool(remote) if remote is not None else None,
        employment_type=str(raw.get("employmentType") or ""),
        salary_min=salary_min,
        salary_max=salary_max,
        salary_currency=currency.upper() if currency else None,
        salary_period=period,
        salary_text=salary_text,
        description=str(raw.get("descriptionPlain") or raw.get("descriptionHtml") or ""),
        posted_at=parse_datetime(raw.get("publishedAt")),
        attribution="Ashby",
        extra={"board": board, "workplace": workplace},
    )


def fetch_workable(client: HttpClient, account: str) -> list[Job]:
    url = f"https://apply.workable.com/api/v1/widget/accounts/{quote(account)}"
    payload = client.get_json(url, params={"details": "true"})
    raw_jobs = payload.get("jobs") or []
    company = str(payload.get("name") or account)
    return [normalize_workable_job(raw, company) for raw in raw_jobs]


def normalize_workable_job(raw: dict[str, Any], company: str = "") -> Job:
    locations = []
    for item in raw.get("locations") or []:
        if isinstance(item, dict):
            locations.append(
                join_location(
                    [
                        str(item.get("city") or ""),
                        str(item.get("region") or ""),
                        str(item.get("country") or ""),
                    ]
                )
            )
    location_text = join_location(
        [
            str(raw.get("city") or ""),
            str(raw.get("state") or ""),
            str(raw.get("country") or ""),
            *locations,
        ]
    )
    telecommuting = raw.get("telecommuting")
    return make_job(
        source="workable",
        source_id=str(raw.get("shortcode") or raw.get("url") or ""),
        title=str(raw.get("title") or "").strip(),
        company=company or "Unknown company",
        url=str(raw.get("url") or raw.get("shortlink") or ""),
        location_text=location_text,
        is_remote=bool(telecommuting) if telecommuting is not None else None,
        employment_type=str(raw.get("employment_type") or ""),
        description=str(raw.get("description") or ""),
        posted_at=parse_datetime(raw.get("published_on") or raw.get("created_at")),
        attribution="Workable",
    )


def fetch_smartrecruiters(client: HttpClient, company: str) -> list[Job]:
    jobs: list[Job] = []
    offset = 0
    while True:
        url = f"https://api.smartrecruiters.com/v1/companies/{quote(company)}/postings"
        payload = client.get_json(url, params={"limit": 100, "offset": offset})
        content = payload.get("content") or []
        for raw in content:
            jobs.append(normalize_smartrecruiters_job(raw, company))
        offset += len(content)
        total = int(payload.get("totalFound") or 0)
        if not content or offset >= total or offset >= 300:
            break
    return jobs


def normalize_smartrecruiters_job(raw: dict[str, Any], company_slug: str = "") -> Job:
    location = raw.get("location") or {}
    location_text = str(location.get("fullLocation") or "")
    if not location_text:
        location_text = join_location(
            [str(location.get("city") or ""), str(location.get("country") or "")]
        )
    remote = None
    if location.get("remote") is True:
        remote = True
    elif location.get("hybrid") is True:
        remote = False
    elif location.get("remote") is False and location.get("hybrid") is False:
        remote = False
    employment = raw.get("typeOfEmployment") or {}
    company = raw.get("company") or {}
    posting_id = str(raw.get("id") or "")
    url = f"https://jobs.smartrecruiters.com/{company_slug}/{posting_id}" if posting_id else str(raw.get("ref") or "")
    return make_job(
        source="smartrecruiters",
        source_id=f"{company_slug}:{posting_id}",
        title=str(raw.get("name") or "").strip(),
        company=str(company.get("name") or company_slug or "Unknown company"),
        url=url,
        location_text=location_text,
        is_remote=remote,
        employment_type=str(employment.get("label") or employment.get("id") or ""),
        description=strip_html(str(raw.get("jobAd") or "")),
        posted_at=parse_datetime(raw.get("releasedDate")),
        attribution="SmartRecruiters",
        extra={"board": company_slug},
    )


def _as_float(value: Any) -> float | None:
    if value in (None, ""):
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None
