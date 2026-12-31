# Job Lead Tracker

A personal automation that collects remote job listings from free public job sources, keeps the ones that match Chai's preferences, emails one digest every morning, and shows the same leads on a public web dashboard. The default setup costs **$0** and runs in the cloud, so no laptop needs to stay on.

Keep this repository **private**.

## Turn it on

The daily run always collects leads and refreshes the dashboard. The email stays off until a sender is configured. The scheduled GitHub Actions run exits successfully with a log message if no email secret is set, so merging this project is safe before setup.

1. Add this GitHub Secret in **Settings → Secrets and variables → Actions**:
   - `RESEND_API_KEY` — your Resend API key. This is the primary sender.
2. Optional secrets:
   - `RESEND_FROM` — the From address. If this is empty, the digest is sent from `Job Leads <onboarding@resend.dev>`.
   - `DIGEST_TO` — the inbox that receives the digest. If this is empty, the digest goes to `charlenecordero28@gmail.com`.
3. `onboarding@resend.dev` only delivers to the email address of the Resend account. Use the Resend account that owns that Gmail address. To send from your own address later, verify `chainnes.com` in Resend and set `RESEND_FROM`.
4. Trigger a test run: open the **Actions** tab, choose **Daily job digest**, click **Run workflow**, then confirm. Check the inbox and the workflow log.

Gmail SMTP is an optional fallback, used only when `RESEND_API_KEY` is not set. To use it, add `GMAIL_ADDRESS` and `GMAIL_APP_PASSWORD` (a Google app password, not the normal Gmail password).

Optional secrets: `GEMINI_API_KEY` for free-tier summaries and `HIMALAYAS_API_KEY` for higher Himalayas limits.

See [docs/BRIEFING.md](docs/BRIEFING.md) for the recommended filters, how to read the scores, and a short morning routine. The same briefing is on the site at `/briefing`.

## Goal

Replace manual daily job searches with a reliable email at about **7:00 AM Philippine Time**, plus a public dashboard for browsing leads and tracking status. The project is also a Python learning project: fetching APIs, cleaning data, filtering, removing duplicates, sending email, and scheduling.

No free tool can index the entire internet. This design covers many public remote-job boards and employer career boards. Use official email alerts from LinkedIn, Indeed, OnlineJobs.ph, and Climatebase to cover the sites that do not offer a suitable free API.

## Filter rules

All rules live in [config/preferences.yaml](config/preferences.yaml).

| Rule | Behavior |
| --- | --- |
| Remote only | Exclude on-site and hybrid jobs. |
| Open to the Philippines | Keep listings that name the Philippines or are open worldwide. Reject jobs restricted to another country or region. |
| Pay | Keep dollar currencies such as USD, AUD, CAD, NZD, SGD, and HKD. Hide peso pay and other non-dollar currencies. Keep unlisted salaries and label them "Salary not listed". |
| Employment type | Contract, part-time, and freelance only. Full-time employment is excluded. Unstated types go to Needs review. |
| Schedule | Accept a morning Manila shift that starts by **11:00 AM PHT**, or flexible, output-based, or async work with self-chosen hours. Fixed night shifts and required US or EU overlap are excluded. |
| Included roles | AI automation engineer, automation engineer, n8n, Make, and Zapier roles, LLM and AI agent engineers, AI implementation, and workflow automation, plus the close synonyms in the config. |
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
    H --> I[Send digest via Resend]
    I -->|after successful send| S
    G --> L[(data/leads.json)]
    L --> D2[Deploy dashboard workflow]
    D2 --> W[Cloudflare Pages dashboard<br/>public, read-only]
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
| Email | Resend is the primary sender; Gmail SMTP is an optional fallback |
| Optional AI | Gemini free tier by default; paid providers stay off unless explicitly opted in |
| Dashboard | Cloudflare Pages (free plan); public lead list; status and notes editing behind optional sign-in; data in Cloudflare D1 |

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



## Job assistant

Open `https://job-lead-tracker.pages.dev/finder`. The page is public. Profile, CV text, saved jobs, notes, and status history stay in the browser. Nothing about a CV is stored on the server.

Steps: Profile, Find, Match, Apply, Track, Prepare, Follow up. After a search, switch between the spreadsheet table and cards. Download Excel or CSV. The Excel file has a styled header, frozen header row, filters, and clickable links. The CSV starts with a UTF-8 BOM so Excel opens it cleanly.

Email alerts are optional. A visitor enters an email, confirms it, and can change frequency or unsubscribe from links in each message. The only server-side personal data is the alert subscription: email, saved search, frequency, timezone, and last send time. Confirmation state and a token hash are stored only so double opt-in and unsubscribe work. Pages cannot run cron jobs, so a small Worker named `job-lead-alerts` sends the digests.

Alert secrets:
- `RESEND_API_KEY` sends confirmation and digest emails. If it is missing, subscriptions still save and the page says alerts start soon.
- `RESEND_FROM` is optional. Without it, mail is sent from `Job Alerts <onboarding@resend.dev>`, which only delivers to the Resend account email until `chainnes.com` is verified.
- `ALERT_TOKEN_SECRET` signs confirm, manage, and unsubscribe links. The deploy creates one if it is missing. Save that value as a GitHub secret so later deploys keep the same links.

The deploy token also needs **Account → Workers Scripts → Edit** to publish the alert Worker.

## Universal job finder

Open `https://job-lead-tracker.pages.dev/finder`. Type a role, pick a category, and click **Generate jobs**. The page searches public sources in parallel, removes duplicates, and lets you filter the results immediately. LinkedIn, Indeed, Glassdoor, OnlineJobs.ph, and JobStreet are not scraped. The page shows an **Open this search** link for each of those sites.

The finder runs inside the existing Cloudflare Pages worker. Results are cached in KV for 3 hours. Each network may run 8 searches per minute. Workers AI ranks the returned jobs only. If the AI binding is missing, the page falls back to a simple profile match.

### Sources

No key needed: Remotive, Remote OK, Jobicy, Himalayas, Arbeitnow, We Work Remotely RSS, Working Nomads, The Muse, Hacker News "Who is hiring" via Algolia, and the public Greenhouse, Lever, and Ashby boards listed in `config/finder-companies.json`. If a source blocks automated requests, the finder records the error and continues with the others.

Optional keys, stored as Cloudflare Pages secrets. The finder works without them:

| Secret | Free signup |
| --- | --- |
| `JSEARCH_RAPIDAPI_KEY` | RapidAPI, JSearch API. This indexes Google for Jobs, which can include LinkedIn, Indeed, Glassdoor, and ZipRecruiter listings. |
| `ADZUNA_APP_ID` and `ADZUNA_APP_KEY` | https://developer.adzuna.com/ |
| `JOOBLE_API_KEY` | https://jooble.org/api/about |
| `CAREERJET_AFFID` | https://www.careerjet.com/partners/ |
| `SERPAPI_KEY` | https://serpapi.com/ |
| `USAJOBS_API_KEY` | https://developer.usajobs.gov/ |

Add a secret with `npx wrangler pages secret put NAME --project-name job-lead-tracker`, then run **Deploy dashboard** again.

The deploy token also needs **Account → Workers KV Storage → Edit** so the workflow can create the cache. If that permission is missing, search still works and simply skips the cache.

## Dashboard

The dashboard lives in [`web/`](web/) and runs on **Cloudflare Pages** at `https://job-lead-tracker.pages.dev`. If that name is taken, Cloudflare adds a few characters to it; the **Deploy dashboard** run summary shows the real address. Everything fits in Cloudflare's free plan.

You can browse the collected leads and filter by role, keyword, pay, shift, contract type, remote eligibility, source, posted date, closing date, fit score, and status. Filters are saved in the page address, so a view can be shared. Statuses are New, Saved, Applied, and Rejected.

**The lead list is public and read-only.** Notes are never shown on the public page. To change a status or write a note, turn sign-in on; see **Turning sign-in on** below.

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
- After a daily digest run saves new leads, it starts the same deploy. Missing email secrets skip only the email. Leads are still collected, saved, and redeployed.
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
- The public lead list stays open. If `AUTH_ENABLED` is `true` but no password is set, editing stays locked.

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

# Send the digest (needs RESEND_API_KEY, or the Gmail fallback secrets)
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

---

## Portfolio summary

**Job Lead Tracker** is listed on [charlenecordero.com/portfolio](https://charlenecordero.com/portfolio) under **AI & Automation**.

Tracker that pulls remote dollar-paying roles from public job boards, ranks them against saved preferences, and emails a daily 7 AM digest.

- **Portfolio status:** Live
- **Live demo:** [https://job-lead-tracker.pages.dev](https://job-lead-tracker.pages.dev)
- **Portfolio tags:** Python, GitHub Actions, Web dashboard

## Features

- Collects remote roles from public job boards
- Ranks leads against saved preferences
- Daily 7 AM email digest
- Web dashboard with filters

## Project structure

Top-level files and folders:

```
.env.example
.github/
.gitignore
README.md
config/
data/
docs/
job_lead_tracker/
pyproject.toml
requirements-dev.txt
requirements.txt
tests/
web/
```

## Roadmap

- More public job sources
- Application status tracking

## License

No license file is included yet. Until one is added, all rights are reserved by the author. Ask before reusing the code or content.
