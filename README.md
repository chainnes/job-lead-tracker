# Job Lead Tracker

A personal automation that collects remote job listings from free public job sources, keeps the ones that match Chai's preferences, emails one digest every morning, and shows the same leads in a private web dashboard. The default setup costs **$0** and runs in the cloud, so no laptop needs to stay on.

Keep this repository **private**.

## Turn it on

The daily email stays off until Gmail is connected. The scheduled GitHub Actions run exits successfully with a log message if the secrets are missing, so merging this project is safe before setup.

1. Add these GitHub Secrets in **Settings → Secrets and variables → Actions**:
   - `GMAIL_ADDRESS` — the Gmail account that sends the digest
   - `GMAIL_APP_PASSWORD` — a Google app password, not the normal Gmail password
   - `DIGEST_TO` — optional; the inbox that receives the digest. If this is empty, the digest goes to `GMAIL_ADDRESS`
2. Create a Gmail app password:
   - Turn on [2-Step Verification](https://myaccount.google.com/signinoptions/two-step-verification) for the Google account
   - Open [App passwords](https://myaccount.google.com/apppasswords)
   - Create a password named `Job Lead Tracker`
   - Copy the 16-digit password into the `GMAIL_APP_PASSWORD` secret
3. Trigger a test run: open the **Actions** tab, choose **Daily job digest**, click **Run workflow**, then confirm. Check the inbox and the workflow log.

Optional secrets: `GEMINI_API_KEY` for free-tier summaries, `HIMALAYAS_API_KEY` for higher Himalayas limits, and `RESEND_API_KEY` if you later switch `EMAIL_PROVIDER` to `resend`.

## Goal

Replace manual daily job searches with a reliable email at about **7:00 AM Philippine Time**, plus a private dashboard for browsing leads and tracking status. The project is also a Python learning project: fetching APIs, cleaning data, filtering, removing duplicates, sending email, and scheduling.

No free tool can index the entire internet. This design covers many public remote-job boards and employer career boards. Use official email alerts from LinkedIn, Indeed, OnlineJobs.ph, and Climatebase to cover the sites that do not offer a suitable free API.

## Filter rules

All rules live in [config/preferences.yaml](config/preferences.yaml).

| Rule | Behavior |
| --- | --- |
| Remote only | Exclude on-site and hybrid jobs. |
| Open to the Philippines | Keep Philippines, worldwide, APAC, Asia, and Southeast Asia listings. Reject jobs restricted to other countries. |
| Pay | Rank USD and AUD first, then other foreign currencies. Keep unlisted salaries and label them "Salary not listed". Local PHP pay is ranked lower; set exclude_local_currency: true to hide it. |
| Employment type | Accept all types: part-time, contract, freelance, project-based, and full-time. |
| Schedule | Accept a start by **11:00 AM PHT**, or flexible/asynchronous work. Convert other time zones with Python zoneinfo, which handles daylight saving time. Required starts before 06:00 AM PHT are treated as overnight shifts and go to **Needs review**. |
| Included roles | AI Automation Specialist, Automation Developer, AI Implementation Specialist, AI Engineer, Creative Technologist, Workflow Automation Specialist, GIS & Remote Sensing Specialist, plus the close synonyms in the config. |
| Excluded roles | Generic software engineer roles, Business Insights Analyst, Power Platform / Power Automate, Data Analyst, Data Scientist, anything titled "Junior" or "Jr", and AI data-labeling, annotation, training, or rating gigs. |

Exclusions take priority over included titles. Jobs whose location or schedule is unclear go into a separate **"Needs review"** section instead of being presented as confirmed matches.

## Architecture

```mermaid
flowchart TD
    A[GitHub Actions cron<br/>23:00 UTC = 07:00 PHT] --> B[Fetch enabled public APIs and RSS feeds]
    C[config/preferences.yaml] --> B
    C --> E
    B --> D[Normalize into one job format]
    D --> E[Filter: remote, Philippines, titles, exclusions, schedule]
    E --> F[Remove duplicates and previously sent jobs]
    S[(data/seen.json<br/>private repo)] --> F
    F --> G[Rule-based ranking<br/>prefer USD / AUD]
    G --> H[Optional LLM summaries<br/>Gemini free tier by default]
    H --> I[Send digest via Gmail SMTP]
    I -->|after successful send| S
    G --> L[(data/leads.json)]
    L --> W[Private web dashboard]
    W --> P[(Postgres / local PGlite<br/>status and notes)]
```

Each email run follows this order:

1. Fetch every enabled source. If one source fails, continue with the others and mention the failure in the email.
2. Convert all listings into a common format.
3. Apply the hard filters in the config.
4. Remove duplicates within the run and jobs already emailed.
5. Rank the remaining jobs and optionally add AI summaries for a small number of them.
6. Send one digest with **Matches** and **Needs review** sections.
7. Save the included jobs as sent **only after** the email succeeds.
8. Write `data/leads.json` so the dashboard can show the same collected leads.

## Tech stack

| Layer | Choice |
| --- | --- |
| Collector | Python 3.11+ with requests, PyYAML, and feedparser |
| Scheduler | GitHub Actions, daily at 23:00 UTC, plus manual `workflow_dispatch` |
| Deduplication | SHA-256 hashes in `data/seen.json` |
| Email | Gmail SMTP with an app password; Resend is optional |
| Optional AI | Gemini free tier by default; paid providers stay off unless explicitly opted in |
| Dashboard | Next.js, private Grok Bot sign-in, Postgres on publish and PGlite locally |

## Setup

1. Install Python 3.11 or newer and clone this private repository.
2. Create a virtual environment and install dependencies:

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
```

3. Review [config/preferences.yaml](config/preferences.yaml). Add companies you like under `company_boards`.
4. Copy `.env.example` to `.env` for local email tests. Never commit `.env`.
5. Run a dry run:

```bash
python3 -m job_lead_tracker --dry-run
```

This writes `output/digest.html` and `data/leads.json`. It does not send email or change `data/seen.json`.

6. Add the GitHub Secrets listed in **Turn it on**.
7. Run the workflow manually from the **Actions** tab.
8. Keep the daily schedule enabled. Pull from `main` before pushing local changes, because the workflow commits history updates.

To change the schedule, remember that Manila is UTC+8 all year. Avoid enabling paid services unless you deliberately want paid usage.

## Dashboard

The dashboard lives in [`web/`](web/). It is meant to be published as a **private** Grok Build app, so Grok Bot sign-in is the only login. There is no custom password page.

Locally:

```bash
cd web
npm install
npm run dev
```

Open `http://127.0.0.1:3000`. Local development uses a simulated viewer from `web/cursor/identity.dev.ts` and a local PGlite database. On the published private app, only the signed-in owner can open it, and statuses are stored in the app's Postgres database.

The dashboard can:

- browse collected matches and needs-review leads
- search and filter by section or status
- mark each lead New / Interested / Applied / Interview / Rejected / Skipped
- save notes

The daily email workflow still runs on its own. After it commits a new `data/leads.json`, republish or refresh the dashboard data so the site shows the latest leads.

## Usage

```bash
# See today's digest without sending email
python3 -m job_lead_tracker --dry-run

# Send the digest (needs Gmail secrets in the environment)
python3 -m job_lead_tracker

# Tests and lint
pytest -q
ruff check job_lead_tracker tests
```

## Configuration

Edit [config/preferences.yaml](config/preferences.yaml) to change titles, exclusions, ranking points, enabled sources, and company board slugs. Example:

```yaml
company_boards:
  greenhouse: [gitlab]
  lever: []
  ashby: []
  workable: []
  smartrecruiters: []
```

Restricted sources stay disabled: LinkedIn scraping, OnlineJobs.ph, JobSpy, Climatebase, and the ReliefWeb JSON API.

## Reading a digest

Each job shows its title, company, location, employment type, salary, schedule, source, and original link. Check every listing before applying: some postings close quickly, some omit pay or hours, and some are scams. Never pay a fee to apply for a job.

## Risks

- **Terms of service:** Use official APIs and RSS feeds. Credit each source and link back to it. Keep scrapers for LinkedIn, OnlineJobs.ph, and Climatebase disabled.
- **Rate limits:** Run once a day, pause between requests, use timeouts, and back off on HTTP 429.
- **Secrets:** Store keys in GitHub Secrets and local `.env` files ignored by Git. Revoke and replace any key that leaks.
- **Privacy:** Do not send personal contact details or a full CV to free-tier LLMs.
- **Reliability:** Free APIs and quotas change. A failed source should not prevent the rest of the digest from arriving. ReliefWeb's public RSS may return a bot challenge; the run continues without it.
- **Missed or repeated email:** If the email is sent but saving history fails, the next run may repeat some jobs. Saving only after sending avoids losing jobs.

More design notes, a module-by-module walkthrough, and recruiter talking points are in [docs/PROJECT_DOCUMENTATION.md](docs/PROJECT_DOCUMENTATION.md). Research sources are in [docs/RESEARCH.md](docs/RESEARCH.md).
