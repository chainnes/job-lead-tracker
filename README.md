# Job Lead Tracker

A personal automation that collects remote job listings from free public job sources, keeps the ones that match Chai's preferences, and emails one digest every morning. The default setup costs **$0** and runs in the cloud, so no laptop needs to stay on.

> **Status:** This repository currently contains the research, recommended design, and filter configuration. The working application is to be added next.

Keep this repository **private**.

## Goal

Replace manual daily job searches with a reliable email at about **7:00 AM Philippine Time**. The project also serves as a learning project in Python: fetching APIs, cleaning data, filtering, removing duplicates, sending email, and scheduling.

No free tool can index the entire internet. This design covers many public remote-job boards and employer career boards. Use official email alerts from LinkedIn, Indeed, OnlineJobs.ph, and Climatebase to cover the sites that do not offer a suitable free API.

## Filter rules

All rules live in [config/preferences.yaml](config/preferences.yaml).

| Rule | Behavior |
| --- | --- |
| Remote only | Exclude on-site and hybrid jobs. |
| Open to the Philippines | Keep Philippines, worldwide, APAC, Asia, and Southeast Asia listings. Reject jobs restricted to other countries. |
| Pay | Rank USD and AUD first, then other foreign currencies. Keep unlisted salaries and label them "Salary not listed". Local PHP pay is ranked lower; set exclude_local_currency: true to hide it. |
| Employment type | Accept all types: part-time, contract, freelance, project-based, and full-time. |
| Schedule | Accept a start by **11:00 AM PHT**, or flexible/asynchronous work. Convert other time zones with Python zoneinfo, which handles daylight saving time. Required starts before 06:00 AM PHT are treated as overnight shifts. |
| Included roles | AI Automation Specialist, Automation Developer, AI Implementation Specialist, AI Engineer, Creative Technologist, Workflow Automation Specialist, GIS & Remote Sensing Specialist, plus the close synonyms in the config. |
| Excluded roles | Generic software engineer roles, Business Insights Analyst, Power Platform / Power Automate, Data Analyst, Data Scientist, anything titled "Junior" or "Jr", and AI data-labeling, annotation, training, or rating gigs. |

Exclusions take priority over included titles. Jobs whose location or schedule is unclear go into a separate **"Needs review"** section instead of being presented as confirmed matches.

## Recommended stack

| Layer | Choice | Why |
| --- | --- | --- |
| Language | Python 3.11+ with requests, PyYAML, and feedparser | Matches the Python you are learning; email, hashing, and JSON are built in. |
| Scheduler | GitHub Actions, once daily | Runs for free in a private repo without keeping a computer on. |
| Sources | Himalayas and Jobicy first; then Remote OK, We Work Remotely, Remotive, Working Nomads, ReliefWeb RSS, and selected company ATS boards | Himalayas and Jobicy can filter for the Philippines and provide structured salary fields. |
| Deduplication | JSON file of sent-job hashes committed to this private repo | No database or extra account needed. |
| Email | Gmail SMTP with a Google app password | Sends straight to your own Gmail; one email a day is far below limits. |
| Optional AI | Gemini free tier for short summaries and fit scores | Useful after hard filters. Paid pay-per-use scoring is optional and off by default. |

If you prefer not to write Python, the best alternative is **Google Apps Script + Google Sheets + MailApp**, which is also free.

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
```

Each run should follow this order:

1. Fetch every enabled source. If one source fails, continue with the others and mention the failure in the email.
2. Convert all listings into a common format.
3. Apply the hard filters in the config.
4. Remove duplicates within the run and jobs already emailed.
5. Rank the remaining jobs and optionally add AI summaries for a small number of them.
6. Send one digest with **Matches** and **Needs review** sections.
7. Save the included jobs as sent **only after** the email succeeds.

## Comparison of options

Full details, tested endpoints, and caveats are in [docs/RESEARCH.md](docs/RESEARCH.md). Research date: December 29, 2026.

### Job sources

| Source | Auth | Philippines / remote filtering | Salary data | Main limit or caveat |
| --- | --- | --- | --- | --- |
| [Himalayas](https://himalayas.app/docs/remote-jobs-api) | None; optional free key | country=PH search; remote-only board | Structured min/max and currency, often null | 20 results/page; free key: 60/min, 10,000/day |
| [Jobicy](https://jobicy.com/jobs-rss-feed) | None | geo=philippines; remote-only board | Structured, when supplied | Last 7 days; 3-hour delay; use /api/jobs |
| [Remote OK](https://remoteok.com/api) | None | Filter text locally | Min/max; no separate currency in sample | About 100 recent jobs; skip first array item |
| [Remotive](https://github.com/remotive-com/remote-jobs-api) | None | Filter locally | Free text | Only 10 jobs returned in testing; 24-hour delay; max 4 requests/day advised |
| [We Work Remotely RSS](https://weworkremotely.com/remote-job-rss-feed) | None | Region and country fields | No dedicated field | Attribution required |
| [Working Nomads](https://www.workingnomads.com/api/exposed_jobs/) | None | Location text | No dedicated field | Undocumented; 34 jobs in testing |
| [Arbeitnow](https://www.arbeitnow.com/blog/job-board-api) | None | remote flag; mostly Europe | No dedicated field | 300 jobs/page; low value for PH |
| [Greenhouse](https://docs.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api), [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api), [Workable](https://help.workable.com/hc/en-us/articles/115012771647-Using-the-Workable-API-to-create-a-careers-page), SmartRecruiters | None for public reads | Filter company listings locally | Varies; Ashby is the most consistent | Need each company's board slug |
| [ReliefWeb](https://apidoc.reliefweb.int/) | API needs approved app name; RSS needs none | Country fields; many on-site jobs | No dedicated field in RSS | Use the RSS feed unless approval is granted |
| [Climatebase](https://climatebase.org/jobs) | No public API found | Not verified | Not verified | Automated request got 403; use its own alerts |
| [JobSpy](https://github.com/speedyapply/JobSpy) | None | Search parameters for LinkedIn, Indeed, Glassdoor, etc. | Sometimes; may be estimated | Scraping can violate site terms; not recommended |
| [OnlineJobs.ph](https://www.onlinejobs.ph/terms) | n/a | Focused on Filipino workers | Varies by post | Terms prohibit automated access without permission |

### Schedulers

| Option | Free allowance | Link |
| --- | --- | --- |
| **GitHub Actions** | GitHub Free: $12/month of private-repo compute, about 2,000 Linux minutes | [Billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |
| Cloudflare Workers Cron | 100,000 requests/day; 10 ms CPU; 50 subrequests; 5 cron triggers | [Limits](https://developers.cloudflare.com/workers/platform/limits/) |
| Google Apps Script | 6 minutes/run; 90 minutes/day of triggers | [Quotas](https://developers.google.com/apps-script/guides/services/quotas) |
| n8n | Self-hosted Community Edition; Cloud starts at €20/month billed annually | [Pricing](https://n8n.io/pricing/) |
| Make | 1,000 credits/month; 2 active scenarios | [Pricing](https://www.make.com/pricing) |
| Zapier | 100 tasks/month; two-step Zaps | [Pricing](https://zapier.com/pricing) |

### Storage

| Option | Free allowance | Link |
| --- | --- | --- |
| **JSON in private repo** | Included with the repository | Local file committed by GitHub Actions |
| SQLite | Built into Python | Better for local use than daily Git commits |
| Google Sheets | API available at no additional cost; 60 reads and 60 writes/minute per user per project | [Limits](https://developers.google.com/workspace/sheets/api/limits) |
| Supabase | 500 MB database; 2 active projects; pauses after 1 week of inactivity | [Pricing](https://supabase.com/pricing) |
| Airtable | 1,000 records/base; 1,000 API calls/month | [Plans](https://support.airtable.com/articles/2277136852-airtable-plans-overview) |

### Email

| Option | Free allowance | Link |
| --- | --- | --- |
| **Gmail SMTP** | About 500 emails/day; needs 2-Step Verification and an app password | [Gmail limits](https://support.google.com/mail/answer/22839?hl=en) |
| Resend | 3,000 emails/month, 100/day; test sender only sends to your own account email | [Pricing](https://resend.com/pricing) |
| Apps Script MailApp | 100 recipients/day on a personal Google account | [Quotas](https://developers.google.com/apps-script/guides/services/quotas) |

### Optional LLM scoring

| Option | Cost | Notes |
| --- | --- | --- |
| **Gemini free tier** | Free for selected models such as gemini-3.5-flash-lite | Default AI option. Free-tier content may be used to improve Google's products. [Pricing](https://aistudio.google.com/docs/pricing) |
| Groq | Free tier available | Fast alternative; check your account's limits. [Limits](https://console.groq.com/docs/rate-limits) |
| Ollama | Free, runs locally | Private, but not convenient for cloud scheduling. [Docs](https://docs.ollama.com/faq) |
| Gemini paid tier | gemini-3.5-flash-lite: $0.30/1M input tokens, $2.50/1M output tokens | Opt-in only. Estimated at well under $1/month for up to 20 jobs/day; see the research doc. |

## Implementation requirements

The finished application should:

- Run daily with GitHub Actions at cron 0 23 * * * (07:00 Asia/Manila), and support manual runs with workflow_dispatch.
- Enable the useful public sources by default and let companies be added under company_boards.
- Send dry-run output to the terminal without sending email or changing saved history.
- Deduplicate by source ID and by normalized company plus title, store only hashes, and mark jobs sent only after successful delivery.
- Preserve source attribution links and escape job content in HTML emails.
- Use GitHub Secrets for credentials. Never commit a .env file.
- Fall back to rule-based ranking if an LLM is unavailable, and never automatically switch from free to paid usage.
- Treat job descriptions as untrusted input to any LLM, and never let an LLM override hard exclusion rules.
- Include automated tests that run offline, a README setup guide, and detailed project documentation.

## Setup and usage

Once the application code is added, the expected setup is:

1. Install Python 3.11 or newer and clone this private repository.
2. Create a virtual environment and install the dependencies listed in the application's requirements file.
3. Review [config/preferences.yaml](config/preferences.yaml). Add companies you like under company_boards.
4. Run a local dry run to see which jobs match.
5. Enable Google 2-Step Verification and create a [Google app password](https://myaccount.google.com/apppasswords).
6. In the GitHub repository, open **Settings → Secrets and variables → Actions** and add GMAIL_ADDRESS, GMAIL_APP_PASSWORD, and DIGEST_TO. Optionally add GEMINI_API_KEY and HIMALAYAS_API_KEY.
7. Run the workflow manually from the **Actions** tab and check the email and saved history.
8. Keep the daily schedule enabled. Pull from main before pushing local changes, because the workflow will commit daily history updates.

To change the schedule, remember that Manila is UTC+8 all year. Avoid enabling paid services or adding payment methods to free accounts unless you deliberately want paid usage. If paid scoring is enabled, set a provider-side spending limit as well as the application's own cap, because application-side tracking can be imperfect.

## Reading a digest

Each job should show its title, company, location, employment type, salary, schedule, source, and original link. Check every listing before applying: some postings close quickly, some omit pay or hours, and some are scams. Never pay a fee to apply for a job.

## Risks

- **Terms of service:** Use official APIs and RSS feeds. Credit each source and link back to it. Keep scrapers for LinkedIn, OnlineJobs.ph, and Climatebase disabled.
- **Rate limits:** Run once a day, pause between requests, use timeouts, and back off on HTTP 429.
- **Secrets:** Store keys in GitHub Secrets and local .env files ignored by Git. Revoke and replace any key that leaks.
- **Privacy:** Do not send personal contact details or a full CV to free-tier LLMs.
- **Reliability:** Free APIs and quotas change. A failed source should not prevent the rest of the digest from arriving.
- **Missed or repeated email:** If the email is sent but saving history fails, the next run may repeat some jobs. Saving only after sending avoids losing jobs.
