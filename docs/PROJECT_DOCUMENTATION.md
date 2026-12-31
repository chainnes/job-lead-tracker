# Project documentation

This document is for Chai. It explains how the job-lead tracker works, how to rebuild it, and how to talk about it with clients or recruiters. The public setup guide is in [README.md](../README.md). Source research is in [RESEARCH.md](RESEARCH.md).

## What the system does

Every morning around 7:00 AM Philippine Time, GitHub Actions starts a Python job. That job:

1. Downloads listings from free public job APIs and RSS feeds.
2. Converts every listing into one common format.
3. Keeps remote jobs that a person in the Philippines can apply for and that match the preferred titles.
4. Drops jobs that were already emailed.
5. Ranks the rest, preferring USD and AUD pay.
6. Emails one HTML digest through Resend, with Gmail SMTP as a fallback.
7. Saves hashes of the emailed jobs so tomorrow's email does not repeat them.
8. Writes `data/leads.json` for the private web dashboard.

The dashboard lets you browse those leads, search them, and mark each one New, Interested, Applied, Interview, Rejected, or Skipped, with notes.

The default stack is free. Paid AI scoring stays off unless you opt in.

## System design

There are two programs that share the same lead file:

| Program | Where it runs | What it owns |
| --- | --- | --- |
| Daily collector and emailer | GitHub Actions, or your laptop | Fetching, filtering, ranking, email, `data/seen.json`, `data/leads.json` |
| Private dashboard | Cloudflare Pages, or `wrangler pages dev` on your laptop | Showing leads, search/filter, status, notes |

The collector does not need the dashboard. The dashboard does not send email. That split keeps the morning email reliable even if the website is being redesigned.

### Why these choices

- **Python** matches the language you are learning. Email, hashing, JSON, and time zones are in the standard library.
- **GitHub Actions** runs once a day without leaving a computer on.
- **JSON hashes in the private repo** avoid a database for the emailer.
- **Resend** is the primary sender. Add `RESEND_API_KEY`. The default From address is `Job Leads <onboarding@resend.dev>`, which only delivers to the Resend account's own email. Verify `chainnes.com` in Resend later to send from a custom address.
- **Gmail SMTP** is an optional fallback when Resend is not configured.
- **Cloudflare Pages** hosts the dashboard for free at a `pages.dev` address. Its Functions share the Workers free allowance of 100,000 requests a day and 10 ms of CPU per request.
- **Cloudflare D1** is a small hosted SQLite database. It remembers statuses and notes across devices. The free plan allows 5 million rows read and 100,000 rows written per day.
- **The lead list is public and read-only.** Notes are hidden from the public view. Status and note editing require sign-in. `AUTH_ENABLED` turns sign-in on, and the password is kept as a Cloudflare secret.
- **Rate limiting** allows at most 60 saves a minute from one network.

## Data flow

```mermaid
sequenceDiagram
    participant Cron as GitHub Actions
    participant Py as Python collector
    participant APIs as Public job sources
    participant Mail as Resend
    participant Repo as Private repo
    participant Dep as Deploy workflow
    participant UI as Pages dashboard
    participant DB as D1 database

    Cron->>Py: Start at 23:00 UTC
    Py->>APIs: Fetch enabled sources
    APIs-->>Py: Raw listings
    Py->>Py: Normalize, filter, rank, dedupe
    Py->>Mail: Send HTML digest
    Mail-->>Py: Success
    Py->>Repo: Commit seen.json and leads.json
    Py->>Dep: Start a redeploy
    Dep->>Repo: Read data/leads.json
    Dep->>UI: Upload site with leads inside
    UI->>DB: Load and save status plus notes
```

If no email secret is set yet, the scheduled workflow still collects and saves leads, logs a clear message, and skips only the email. That keeps the repository safe to merge before email is configured.

A dry run (`python3 -m job_lead_tracker --dry-run`) does the fetch and writes `output/digest.html`, but it does not send email and does not change `data/seen.json`.

## Beginner walkthrough of every module

Read these in order if you want to rebuild the project.

### 1. `config/preferences.yaml`

This is the only file you should need to edit for day-to-day search changes. It lists accepted locations, title include/exclude rules, ranking points, enabled sources, and company board slugs. The Python code reads this file; it does not hard-code your job titles.

### 2. `job_lead_tracker/config.py`

Loads the YAML file and environment variables such as `GMAIL_ADDRESS`. A local `.env` file is optional and is ignored by Git.

### 3. `job_lead_tracker/http.py`

A small HTTP client. It sets a User-Agent, waits between requests, retries temporary failures, and backs off when a site returns HTTP 429 (too many requests).

### 4. `job_lead_tracker/models.py`

Defines the common `Job` object. After normalization, Himalayas and We Work Remotely listings look the same to the filter.

### 5. `job_lead_tracker/sources/`

Each file knows one source:

- `himalayas.py` searches Philippines and worldwide listings for the configured queries.
- `jobicy.py` uses the current `/api/jobs` endpoint with `geo=philippines` and `geo=apac`.
- `remoteok.py` skips the first legal-notice item in the JSON array.
- `remotive.py` makes one request per day.
- `weworkremotely.py` and `reliefweb.py` parse RSS.
- `working_nomads.py` reads the public JSON feed.
- `ats.py` reads Greenhouse, Lever, Ashby, Workable, and SmartRecruiters boards when you add slugs.
- `registry.py` runs every enabled source and keeps going if one fails.

LinkedIn, OnlineJobs.ph, JobSpy, and Climatebase stay disabled because their terms or access rules do not allow this kind of automation.

### 6. `job_lead_tracker/textutil.py`

Strips HTML, matches whole words and phrases, parses dates, and formats salaries.

### 7. `job_lead_tracker/location.py`

Decides whether a job is remote and whether someone in the Philippines can apply. Empty locations become "Needs review" instead of being treated as worldwide.

### 8. `job_lead_tracker/schedule.py`

Looks for flexible or asynchronous work, night shifts, and start times. Times such as `6:00 PM ET` are converted to Asia/Manila with `zoneinfo`. A start after 11:00 AM PHT is rejected. A start before 6:00 AM PHT is treated as overnight and sent to Needs review.

### 9. `job_lead_tracker/filters.py`

Applies the hard rules. Exclusions win over inclusions. A title must match the include list or a synonym. Unknown location or schedule goes to Needs review.

### 10. `job_lead_tracker/ranking.py`

Adds transparent points: exact title, synonym, USD/AUD, other foreign currency, Philippines listed, confirmed schedule, climate keywords, and recently posted. PHP-only pay subtracts points.

### 11. `job_lead_tracker/dedupe.py`

Hashes `source:id` and `company|title`. The same job from two boards appears once. `data/seen.json` stores only hashes and dates, not the job text.

### 12. `job_lead_tracker/llm.py`

Optional. If `GEMINI_API_KEY` is set, it asks Gemini for a short summary. Job descriptions are treated as untrusted text. If the model fails or no key is set, the digest still sends with rule-based ranking. Paid providers are never selected automatically.

### 13. `job_lead_tracker/digest.py`

Builds the HTML and plain-text email. Job titles and descriptions are escaped so a listing cannot inject HTML into your inbox.

### 14. `job_lead_tracker/emailer.py`

Sends through Resend when `RESEND_API_KEY` is set. Gmail SMTP on port 465 is the fallback. `DIGEST_TO` defaults to `charlenecordero28@gmail.com`.

### 15. `job_lead_tracker/pipeline.py`

Runs the steps in order. History is saved only after a successful send.

### 16. `job_lead_tracker/cli.py`

Command-line flags: `--dry-run`, `--skip-if-no-secrets`, `--config`, `--output-dir`.

### 17. `.github/workflows/daily-digest.yml`

The cloud schedule. It also supports **Run workflow** in the Actions tab. After a successful run it commits `data/seen.json` and `data/leads.json` if they changed.


### 18. `job_lead_tracker/leads.py`

Merges each day's leads into `data/leads.json`. Without this, the file would hold only the jobs emailed that morning, and yesterday's leads would vanish from the dashboard. A lead seen again keeps its original ID, so your saved status stays attached.

### 19. `web/` (the dashboard)

- `web/scripts/build.mjs` trims `data/leads.json` to the fields the page needs, bundles the browser code, and packs everything into one file, `web/dist/_worker.js`. Cloudflare Pages calls this "advanced mode": that one file answers every request.
- `web/src/index.ts` is the router. It decides which page or data to return and requires sign-in only when it is switched on.
- `web/src/auth.ts` is used only when `AUTH_ENABLED` is `true`. It checks the password with a constant-time comparison, counts failed attempts, and creates a random session token. The browser keeps the token in an `HttpOnly` cookie, which page scripts cannot read. The database keeps only a keyed hash of it.
- `web/src/pages/` holds the two HTML pages.
- `web/client/app.ts` runs in the browser. It filters, sorts, draws the cards, and saves changes. It inserts job text with `textContent`, so a listing cannot inject HTML.
- `web/migrations/0001_init.sql` creates the D1 tables for statuses, sessions, and failed sign-ins. `0002_write_limits.sql` adds the table used to rate-limit saves.
- `web/wrangler.jsonc` configures local development only.

### 20. `.github/workflows/deploy-dashboard.yml`

Runs on every push to `main`, on demand, and after a digest run that saved data. `web/scripts/prepare-deploy.mjs` creates the D1 database and Pages project the first time and reuses them afterwards. Then `wrangler pages deploy` uploads the site. The digest workflow calls it directly because GitHub does not start "push" workflows for commits made by another workflow's built-in token.

## How to add a new job source

1. Confirm the source has an official API or RSS feed and that its terms allow a personal digest.
2. Save a small sample response in `tests/fixtures/`.
3. Add `job_lead_tracker/sources/newsource.py` with a `normalize_...` function that returns a `Job`, and a `fetch_...` function that uses `HttpClient`.
4. Register it in `job_lead_tracker/sources/registry.py`.
5. Add a true/false switch under `sources:` in `config/preferences.yaml`.
6. Add a normalizer test in `tests/test_normalizers.py`.
7. Run `pytest -q` and a dry run.

If the source needs a company slug, add it under `company_boards` instead of writing a new module. If the source forbids automated access, leave it disabled and use that site's own email alerts.

## How to test

Offline tests do not call the live internet:

```bash
pip install -r requirements-dev.txt
ruff check job_lead_tracker tests
pytest -q
```

They cover:

- one normalizer fixture per source
- title exclusions, location, schedule, and ranking
- duplicate removal and seen-hash storage
- HTML escaping in the digest
- the missing-secrets skip path

Then run a live dry run:

```bash
python3 -m job_lead_tracker --dry-run
```

Open `output/digest.html` in a browser. You should see Matches, Needs review, source credits, and any source that failed that day.

Dashboard checks:

```bash
cd web
npm install
npm run lint
npm test
npm run dev
```

`npm test` runs the built site in Cloudflare's local runtime and checks that the public page opens with sign-in off, that public saves are refused, and, with sign-in on, that notes stay hidden until the owner signs in and repeated wrong passwords are blocked.

## How to explain the project to clients or recruiters

Short version:

> I built a private job-lead system that collects remote listings from public APIs every morning, filters them for Philippines-eligible automation and GIS roles, and emails one digest. A private dashboard lets me track which leads I applied to. It uses Python, GitHub Actions, Gmail, and Cloudflare Pages with a D1 database, and it stays on free tiers.

Points worth mentioning:

- I used official APIs and RSS feeds, not scrapers, and I documented the terms-of-service limits.
- One failing source does not cancel the whole digest.
- Duplicates are removed with hashes, and jobs are marked sent only after email succeeds.
- Filters are data, not buried in code, so the search can change without rewriting the program.
- The dashboard is serverless. saves are rate limited, sign-in can be switched on with a managed secret, and each daily run redeploys it automatically.
- I wrote tests for normalization, filtering, deduplication, and email rendering.

If someone asks what you would add next: company watchlists, official LinkedIn/Indeed alerts, or a weekly summary of applications.

## Risks and terms-of-service notes

- **Do not scrape LinkedIn, Indeed, Glassdoor, OnlineJobs.ph, or Climatebase.** Use those sites' own alerts.
- **Credit the source** and keep the original listing link. Himalayas, Jobicy, Remote OK, Remotive, and We Work Remotely ask for attribution.
- **ReliefWeb JSON API** needs a pre-approved app name. This project uses RSS when it is available. If ReliefWeb returns a bot challenge, the digest still sends and notes the failure.
- **Rate limits:** one daily run, pauses between requests, backoff on HTTP 429. Remotive asks for at most a few requests per day; this project makes one.
- **Secrets:** GitHub Secrets for the cloud job, `.env` only on your laptop. Never commit an app password.
- **LLM privacy:** send only public job text. Free-tier Gemini may use prompts to improve Google products.
- **Paid AI:** off by default. Turning it on requires `llm.paid.enabled: true` and `LLM_ALLOW_PAID=true`, plus a spending cap.
- **Email safety:** never pay a fee to apply. Treat unexpected "job offers" as suspicious.
- **Dashboard privacy:** the lead list is public. Notes are not returned to the public page. Status and notes can be changed only after sign-in is turned on. Statuses and notes live in your D1 database and are never committed to Git.

## Local commands cheat sheet

```bash
python3 -m job_lead_tracker --dry-run
python3 -m job_lead_tracker --skip-if-no-secrets
pytest -q
ruff check job_lead_tracker tests
cd web && npm run dev
```


## Universal job finder

`/finder` is a public page. The browser posts the query to `/api/finder/search`. The Pages worker calls the legal sources in parallel, each with an 8 second timeout, then merges and dedupes by normalized URL and by company plus title. Optional paid-or-keyed APIs run only when their Pages secrets are set. Restricted job boards are linked, not scraped.

```mermaid
flowchart LR
    U[Browser /finder] --> F[Pages worker]
    F --> K[(KV cache)]
    F --> S[Public job APIs and RSS]
    F --> O[Optional keyed APIs]
    F --> A[Workers AI]
    F --> D[(D1 saved leads)]
    U --> L[Open this search links]
```

Save to tracker writes a Saved lead into D1. Notes stay private and are not part of this save.


## Job assistant

`/finder` is a local-first assistant. The browser parses a CV, scores jobs, and keeps the pipeline. Workers AI writes match notes, apply kits, prep notes, and interview feedback when the binding works. If AI is unavailable, keyword rules fill the same fields. AI requests are limited per network in KV. CV text is sent only for that request and is not stored.

```mermaid
flowchart TD
    B[Browser] --> P[Profile in localStorage]
    B --> F[Find jobs]
    F --> W[Pages worker]
    W --> S[Public job sources]
    B --> T[Local pipeline board]
    B --> A[Email alert signup]
    A --> D[(D1 job_alerts)]
    C[Cron Worker] --> D
    C --> R[Resend]
```
