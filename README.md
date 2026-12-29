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
    L --> D2[Deploy dashboard workflow]
    D2 --> W[Cloudflare Pages dashboard<br/>sign-in optional, off for now]
    W --> P[(Cloudflare D1<br/>status and notes)]
```

Each email run follows this order:

1. Fetch every enabled source. If one source fails, continue with the others and mention the failure in the email.
2. Convert all listings into a common format.
3. Apply the hard filters in the config.
4. Remove duplicates within the run and jobs already emailed.
5. Rank the remaining jobs and optionally add AI summaries for a small number of them.
6. Send one digest with **Matches** and **Needs review** sections.
7. Save the included jobs as sent **only after** the email succeeds.
8. Add the collected leads to `data/leads.json` and redeploy the dashboard so it shows them.

## Tech stack

| Layer | Choice |
| --- | --- |
| Collector | Python 3.11+ with requests, PyYAML, and feedparser |
| Scheduler | GitHub Actions, daily at 23:00 UTC, plus manual `workflow_dispatch` |
| Deduplication | SHA-256 hashes in `data/seen.json` |
| Email | Gmail SMTP with an app password; Resend is optional |
| Optional AI | Gemini free tier by default; paid providers stay off unless explicitly opted in |
| Dashboard | Cloudflare Pages (free plan); optional password sign-in, off for the prototype; statuses and notes in Cloudflare D1 |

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

This writes `output/digest.html` and a preview of the leads in `output/leads.json`. It does not send email or change anything in `data/`.

6. Add the GitHub Secrets listed in **Turn it on**.
7. Run the workflow manually from the **Actions** tab.
8. Keep the daily schedule enabled. Pull from `main` before pushing local changes, because the workflow commits history updates.

To change the schedule, remember that Manila is UTC+8 all year. Avoid enabling paid services unless you deliberately want paid usage.

## Dashboard

The private dashboard lives in [`web/`](web/) and runs on **Cloudflare Pages** at `https://job-lead-tracker.pages.dev`. If that name is taken, Cloudflare adds a few characters to it; the **Deploy dashboard** run summary shows the real address. Everything fits in Cloudflare's free plan.

You can browse the collected leads, search them, filter by section, status, and source, and mark each lead New / Interested / Applied / Interview / Rejected / Skipped with notes.

**For now the dashboard opens without signing in.** Anyone who knows the address can see the leads and change statuses. Password sign-in is built in but switched off; see **Turning sign-in on** below.

### Set up the dashboard

1. In Cloudflare, open [Account API tokens](https://dash.cloudflare.com/?to=/:account/api-tokens) and create a custom token limited to your account with these two permissions:
   - **Account → Cloudflare Pages → Edit**
   - **Account → D1 → Edit**
2. In GitHub, open **Settings → Secrets and variables → Actions** and add:
   - `CLOUDFLARE_API_TOKEN` — the token you just created
   - `CLOUDFLARE_ACCOUNT_ID` — your Cloudflare account ID
3. Open the **Actions** tab, choose **Deploy dashboard**, and click **Run workflow**. The first run creates the Pages project `job-lead-tracker` and the D1 database `job-lead-tracker`, then publishes the site.
4. Open the address. The dashboard appears straight away.

### How it stays up to date

- [`.github/workflows/deploy-dashboard.yml`](.github/workflows/deploy-dashboard.yml) deploys on every push to `main`.
- After a daily digest run saves new leads, it starts the same deploy. If the Gmail secrets are missing, the daily run is skipped and the dashboard keeps its current leads.
- If the Cloudflare secrets are missing, the deploy is skipped with a notice.
- `data/leads.json` keeps up to 500 leads from the last 90 days (change `dashboard_retention_days` and `dashboard_max_leads` in the config). Leads you have marked or annotated stay in the dashboard after that.

### Turning sign-in on

1. In Cloudflare, open **Workers & Pages → job-lead-tracker → Settings → Variables and Secrets**.
2. In the **Production** environment, edit `AUTH_ENABLED` and set it to `true`.
3. Add `DASHBOARD_PASSWORD` as an encrypted secret with a long, unique password of at least 12 characters. From a terminal you can instead run `npx wrangler pages secret put DASHBOARD_PASSWORD --project-name job-lead-tracker`.
4. Run **Deploy dashboard** again so the new settings take effect.

With sign-in on:
- The password is stored only as a Cloudflare secret. Changing it and redeploying signs out every device.
- A session lasts 14 days. Eight wrong passwords from one network lock sign-in there for 15 minutes.
- If `AUTH_ENABLED` is `true` but no password is set, the site stays locked rather than opening to everyone.

To switch sign-in off again, set `AUTH_ENABLED` back to `false` and redeploy.

### Other protections

- Saves are limited to 60 per minute per network, whether or not sign-in is on.
- Leads are bundled inside the server code, so there is no public data file.
- Pages that show leads are marked private and are not cached or indexed.

### Run it locally

```bash
cd web
npm install
npm run dev
```

Open `http://localhost:8788`. Local runs use their own local database. To try sign-in locally, copy `.dev.vars.example` to `.dev.vars`, set a test password, and run `npm run dev -- --binding AUTH_ENABLED=true`.

## Usage

```bash
# See today's digest without sending email
python3 -m job_lead_tracker --dry-run

# Send the digest (needs Gmail secrets in the environment)
python3 -m job_lead_tracker

# Tests and lint
pytest -q
ruff check job_lead_tracker tests

# Dashboard checks
cd web && npm run lint && npm test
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
