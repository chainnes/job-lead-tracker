# Research: Free Job Sources, Schedulers, Storage, Email, and LLM Scoring

Checked on **December 29, 2026 (Asia/Manila)**. Endpoints were tested with unauthenticated HTTP GET requests from a Linux machine. Limits come from the linked provider documentation and can change. Counts below are snapshots from that day, not guarantees.

No single free API covers every job site. Combining several public APIs, RSS feeds, and a watched list of company career boards gives broad coverage; LinkedIn, Indeed, OnlineJobs.ph, and Climatebase still need their own email alerts.

## 1. Live endpoint checks

| Source | Tested URL | Result |
| --- | --- | --- |
| Himalayas browse | https://himalayas.app/jobs/api?limit=2 | 200; reported 124,564 jobs in total |
| Himalayas search | https://himalayas.app/jobs/api/search?q=automation&country=PH | 200; reported 513 matches; several explicitly listed the Philippines |
| Jobicy current | https://jobicy.com/api/jobs?count=3&geo=philippines | 200; country filter applied |
| Jobicy legacy | https://jobicy.com/api/v2/remote-jobs?count=2&geo=philippines | 200, but the response says this is a legacy endpoint |
| Remotive | https://remotive.com/api/remote-jobs | 200; only **10 jobs** returned |
| Remote OK | https://remoteok.com/api | 200; 100 jobs plus a legal-notice object |
| Arbeitnow | https://www.arbeitnow.com/api/job-board-api | 200; 300 jobs, 22 marked remote |
| We Work Remotely | https://weworkremotely.com/remote-jobs.rss | 200; 100 RSS items |
| Working Nomads | https://www.workingnomads.com/api/exposed_jobs/ | 200; 34 jobs |
| Greenhouse | https://boards-api.greenhouse.io/v1/boards/gitlab/jobs | 200; 244 jobs |
| Lever | https://api.lever.co/v0/postings/palantir?mode=json&limit=2 | 200; 2 jobs |
| Ashby | https://api.ashbyhq.com/posting-api/job-board/ashby?includeCompensation=true | 200; 58 jobs, about 2.7 MB |
| Workable | https://apply.workable.com/api/v1/widget/accounts/huggingface?details=true | 200; 7 jobs. The same data was returned by https://www.workable.com/api/accounts/huggingface?details=true |
| SmartRecruiters | https://api.smartrecruiters.com/v1/companies/BoschGroup/postings?limit=2 | 200 |
| ReliefWeb API | https://api.reliefweb.int/v2/jobs?appname=job-lead-tracker&limit=2 | **403**: requires a pre-approved app name. Without the parameter: 400 |
| ReliefWeb RSS | https://reliefweb.int/jobs/rss.xml | 200; 20 items |
| Climatebase robots.txt | https://climatebase.org/robots.txt | **403**: security check |
| OnlineJobs.ph robots.txt | https://www.onlinejobs.ph/robots.txt | 200 |
| Hacker News | https://hacker-news.firebaseio.com/v0/user/whoishiring/submitted.json | 200 |
| Adzuna | https://api.adzuna.com/v1/api/jobs/us/search/1 | 400 without credentials; not pursued |

## 2. Job source details

### Himalayas — primary source

- **Coverage:** Remote jobs from many companies.
- **Auth:** None required. A free API key, sent as an Authorization Bearer token, gives higher limits.
- **Limits:** Free keyed access: 60 requests/minute and 10,000 requests/UTC day per account. Keyless requests share one public allowance with other callers. Use backoff on HTTP 429.
- **Filters:** /jobs/api/search supports q, country (one country per request, e.g. PH), worldwide, exclude_worldwide, seniority, employment_type, timezone, sort, page, and ai_training=hide. Search returns 20 jobs per page.
- **Pagination:** The browse endpoint /jobs/api supports at most 20 jobs per request and cursor pagination with nextCursor. offset is deprecated.
- **Location fields:** locationRestrictions lists allowed countries; an empty array means **worldwide**. timezoneRestrictions contains UTC offsets. A timezone being accepted does not tell you the working hours.
- **Salary:** minSalary, maxSalary, currency, salaryPeriod; often null.
- **Terms:** Credit Himalayas, use the provided applicationLink, and do not republish listings to other job boards.
- **Docs:** https://himalayas.app/docs/remote-jobs-api

### Jobicy — primary source

- **Coverage:** Remote jobs published in the last 7 days, with a three-hour publication delay.
- **Endpoint:** Use the current https://jobicy.com/api/jobs.
- **Auth:** None for public data. A Bearer key can retrieve direct employer/ATS links, but those cost $0.01 per job once per key. The free version uses Jobicy listing URLs.
- **Limits:** Up to 100 results per page; cursor pagination. Documented rate limit: 30 requests/second per IP. A daily run needs far fewer requests.
- **Filters:** geo (including philippines and apac), tag, industry, level, type.
- **Salary:** salaryMin, salaryMax, salaryCurrency, salaryPeriod, when supplied.
- **Caution:** A returned job was tagged "APAC, USA" while its description listed India/US and remote/hybrid. Always recheck the description locally.
- **Terms:** Credit Jobicy with a direct link and keep its original job URL.
- **Docs:** https://jobicy.com/jobs-rss-feed

### Remote OK

- **Coverage:** Remote jobs, with many developer and tech roles. The test returned 100 jobs.
- **Auth:** None.
- **Limits:** No numeric limit was found in the API response. Fetch once per day.
- **Filters:** Filter the location text locally. An empty location field is ambiguous; do not assume it means worldwide.
- **Salary:** salary_min and salary_max; the sampled record had no separate currency field.
- **Parsing:** The first array element contains last_updated and legal terms. Skip it.
- **Terms:** Link back to Remote OK and name it as the source.
- **Source:** https://remoteok.com/api (first element of the response)

### Remotive

- **Coverage:** Remote jobs. The public endpoint returned only 10 jobs in this check, so it is a minor supplement.
- **Auth:** None for the public feed. Remotive also offers a separate paid API.
- **Limits:** Advises a maximum of 4 requests per day; excessive requests (more than twice per minute) are blocked. Make **one request per daily run**. Public listings are delayed by 24 hours.
- **Filters:** Documentation describes category, company_name, search, and limit parameters. In this check, a request with limit=2&search=automation returned the same 10 unrelated jobs as the unfiltered request. Filter locally.
- **Location and salary:** candidate_required_location; salary is free text and may be empty.
- **Terms:** Credit Remotive and link to its URL. Do not republish to third-party job boards.
- **Docs:** https://github.com/remotive-com/remote-jobs-api

### We Work Remotely

- **Coverage:** Remote jobs across several categories. Public RSS feed; category feeds are also listed on its RSS page.
- **Auth:** None.
- **Limits:** No numeric RSS limit verified. Poll once daily.
- **Filters:** Filter locally using region, country, category, and type.
- **Salary:** No dedicated salary field in the sampled item.
- **Terms:** The RSS page says anyone can use the feed if links are attributed to We Work Remotely. Its separate API terms are stricter and restrict storing API data and building competing job-search services. Keep this to a personal digest, store only hashes for deduplication, and keep the original links.
- **Docs:** https://weworkremotely.com/remote-job-rss-feed and https://weworkremotely.com/api-terms-and-guidelines

### Working Nomads

- **Coverage:** Remote jobs. The JSON endpoint returned 34 jobs.
- **Auth:** None.
- **Limits:** No official documentation or numeric limit was verified. The /jobsapi/ page returned 403, and two guessed RSS URLs returned 404.
- **Fields:** url, title, description, company_name, category_name, tags, location, pub_date. No dedicated salary field. Filter location locally.
- **Source:** https://www.workingnomads.com/api/exposed_jobs/ ; terms: https://www.workingnomads.com/terms-and-conditions
- Treat it as a best-effort source because the endpoint could change or disappear.

### Arbeitnow

- **Coverage:** Mostly European jobs collected from employer applicant tracking systems; includes on-site jobs.
- **Auth:** None.
- **Limits:** Pages of up to 300 jobs using ?page=N; data updates hourly. The test response included x-ratelimit-limit: 50; the time window was not verified. Responses are large (about 2.2 MB in the test).
- **Fields:** remote boolean, location, job_types. No dedicated salary field.
- **Terms:** The free API is presented for projects; commercial use should be discussed with Arbeitnow.
- **Docs:** https://www.arbeitnow.com/blog/job-board-api
- Low priority for someone hiring from the Philippines.

### Company applicant tracking systems (ATS)

These APIs require knowing each company's board slug. Take the slug from a careers URL, for example https://job-boards.greenhouse.io/gitlab/... → gitlab. They do not provide a search across all companies. Filter for remote work and Philippine eligibility locally.

| ATS | Endpoint | Filters and useful fields | Salary | Auth and limits |
| --- | --- | --- | --- | --- |
| Greenhouse | https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true | location.name; content=true includes description | Documented pay_transparency=true option returns pay_input_ranges | Public reads need no key. Requests may be rate limited; no numeric limit stated. [Docs](https://docs.greenhouse.io/job-board.html) |
| Lever | https://api.lever.co/v0/postings/{site}?mode=json&skip=0&limit=100 | country, categories.location, workplaceType (remote, hybrid, on-site, unspecified). EU host: api.eu.lever.co | Optional salaryRange with currency, interval, min, max | Public reads worked without a key; numeric limit not verified. [Docs](https://github.com/lever/postings-api) |
| Ashby | https://api.ashbyhq.com/posting-api/job-board/{board}?includeCompensation=true | isRemote, workplaceType, location, secondaryLocations, employmentType; skip unlisted jobs | compensation, if requested and published | Public reads worked without a key; numeric limit not verified. [Docs](https://developers.ashbyhq.com/docs/public-job-posting-api) |
| Workable | https://apply.workable.com/api/v1/widget/accounts/{account}?details=true | telecommuting, country, locations, employment_type | No dedicated salary field in the sampled response | Public widget endpoint worked without a key. Workable's full authenticated API needs an employer token. Numeric limit not verified. [Docs](https://help.workable.com/hc/en-us/articles/115012771647-Using-the-Workable-API-to-create-a-careers-page) |
| SmartRecruiters | https://api.smartrecruiters.com/v1/companies/{company}/postings?limit=100&offset=0 | location.remote, location.hybrid, location.country, typeOfEmployment, experienceLevel | No salary field in the sampled list response | Public reads worked without a key. [Docs](https://developers.smartrecruiters.com/docs/posting-api) |

A telecommuting flag does not always mean worldwide: the sampled Workable job was remote but limited to France/EMEA.

### Climate, GIS, and humanitarian sources

- **ReliefWeb API:** Humanitarian jobs tagged by country, theme, and career category. Every request needs a **pre-approved appname**, requested through ReliefWeb's form. Docs: https://apidoc.reliefweb.int/ and https://apidoc.reliefweb.int/read/resources/jobs/ .
- **ReliefWeb RSS:** The public jobs RSS feed worked without approval. It includes title, link, date, description, and categories. No dedicated salary field or structured remote flag. Use it for GIS, remote sensing, and environmental roles, and filter carefully because many ReliefWeb jobs are on-site.
- **Climatebase:** Climate and sustainability jobs. No official public API was found. The robots.txt request returned a 403 security check. Third-party scrapers exist, but use Climatebase's own job alerts instead. https://climatebase.org/jobs . Climate companies found on Climatebase can also be added to the ATS watchlist if they use a public ATS.
- The general feeds can also find climate jobs by searching Himalayas or Jobicy for "GIS", "remote sensing", or "climate".

### Sites without a suitable public API

- **JobSpy** (python-jobspy): Free open-source Python scraper for LinkedIn, Indeed, Glassdoor, and several other boards. PyPI showed version 1.5.1, requiring Python 3.10+. It supports parameters such as is_remote and location, and returns salary fields when available, some of which may be estimates.
  - Its README says LinkedIn returns 429 for bursts and Glassdoor rate-limits above about 2 requests/second.
  - [LinkedIn's User Agreement](https://www.linkedin.com/legal/user-agreement) prohibits scraping or using bots without consent.
  - Scrapers also break when sites change. Leave JobSpy disabled and use official job alerts. Do not try to bypass blocks.
  - Source: https://github.com/speedyapply/JobSpy
- **OnlineJobs.ph:** Many remote jobs specifically for Filipino workers. No official public API was found, and an attempted RSS path returned an HTML page. Job pages show location-independent work and often wage text, but these are not structured API fields.
  - robots.txt sets Crawl-delay: 5.
  - [OnlineJobs.ph Terms of Use](https://www.onlinejobs.ph/terms), section 7.4, permits personal use **without automated means** unless OnlineJobs expressly grants permission.
  - Do not scrape it. Browse manually or use the site's own notifications.
- **Hacker News "Who is hiring?":** The public Hacker News API returned the post list of the whoishiring account. It is a possible unstructured extra source: monthly threads with free-text comments and no consistent location or salary fields. Not needed for the first version.

## 3. Schedulers and runners

| Option | Verified free limits | Fit |
| --- | --- | --- |
| GitHub Actions | GitHub Free includes **$12 USD/month** of compute for private repositories. Standard Linux is listed at $0.006/minute, equivalent to about **2,000 Linux minutes**. 500 MB artifact storage. If there is no valid payment method, usage is blocked when the allowance runs out. Scheduled runs can be delayed or dropped under load. Docs: [billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions), [schedule](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) | Best for Python. Runs without a laptop. |
| Cloudflare Workers Cron Triggers | Free: 100,000 requests/day, 10 ms CPU time per invocation, 50 subrequests per invocation, 5 cron triggers per account. [Docs](https://developers.cloudflare.com/workers/platform/limits/) | Fast and free, but the CPU and subrequest limits make parsing several large feeds harder. Usually written in JavaScript/TypeScript. |
| Google Apps Script | Consumer account: 6 minutes/run, 90 minutes/day of trigger runtime, 20 triggers/user/script, 20,000 URL Fetch calls/day. [Docs](https://developers.google.com/apps-script/guides/services/quotas) | Best completely Google-based alternative. Uses JavaScript and integrates with Sheets and MailApp. |
| n8n | Self-hosted Community Edition is available at no license cost. n8n Cloud Starter: **€20/month billed annually**, 2,500 executions; Pro: €50/month billed annually, 10,000 executions. Cloud has a free trial, not a permanent free plan. [Pricing](https://n8n.io/pricing/) | Good visual builder. Self-hosting requires an always-on computer or server. |
| Make | Free: 1,000 credits/month, 2 active scenarios, minimum 15-minute interval between scheduled runs. [Pricing](https://www.make.com/pricing) | Usable for a small daily digest; processing every job separately consumes credits. |
| Zapier | Free: 100 tasks/month, two-step Zaps, 15-minute polling. [Pricing](https://zapier.com/pricing) | Too limited for multi-source filtering and deduplication. |

**GitHub scheduling:** 07:00 Asia/Manila = 23:00 UTC on the previous day, so the cron expression is 0 23 * * *. GitHub also supports a timezone setting on schedules. Scheduled workflows run only from the default branch. GitHub documents that scheduled workflows in **public** repositories are disabled after 60 days of inactivity; it is still good practice to check the daily run occasionally.

**Estimated usage:** One 2–3 minute run per day is roughly 60–90 minutes per month, well within the free allowance. This allowance is shared with other private repositories on the same account.

## 4. Storage and deduplication

| Option | Verified free limits | Fit |
| --- | --- | --- |
| JSON file committed to the private repo | No extra service. Store only hashes and sent dates. | Simplest and easy to inspect. GitHub runner files disappear after each run unless committed or saved elsewhere. |
| SQLite | Built into Python. Git history handles binary files poorly. | Good for local development; less convenient to commit daily. |
| Google Sheets | Sheets API use is available at no additional cost. Default: 300 read and 300 write requests/minute per project; 60 reads and 60 writes/minute per user per project. [Docs](https://developers.google.com/workspace/sheets/api/limits) | Best if you want a visual application tracker. Needs Google OAuth or a service account. |
| Supabase | Free: 500 MB database, 2 active projects, 5 GB egress. Paused after 1 week of inactivity; no automatic backups on free. [Pricing](https://supabase.com/pricing) | More than needed now; useful later if SEB shares one database. |
| Airtable | Free: 1,000 records per base, 1,000 API calls per workspace per month, 1 GB attachments. [Docs](https://support.airtable.com/articles/2277136852-airtable-plans-overview) | Friendly interface, but small limits. |

## 5. Email delivery

| Option | Verified free limits and requirements | Fit |
| --- | --- | --- |
| Gmail SMTP | Personal Gmail can send up to about 500 emails/day. Requires 2-Step Verification and a 16-digit app password. Use smtp.gmail.com:465 with SSL or :587 with STARTTLS. [Sending limits](https://support.google.com/mail/answer/22839?hl=en), [app passwords](https://support.google.com/accounts/answer/185833?hl=en) | Recommended. Python's built-in smtplib sends directly to your own inbox. |
| Resend | Free: 3,000 emails/month, **100/day**, 3 domains. Without a verified domain, the resend.dev test sender only delivers to the email address of your Resend account. [Pricing](https://resend.com/pricing), [sender restriction](https://resend.com/docs/knowledge-base/403-error-resend-dev-domain) | Good HTTP alternative, especially for Cloudflare Workers. |
| Apps Script MailApp | Consumer: 100 email recipients/day; Workspace: 1,500/day. Maximum body size 200 KB for consumer accounts. [Docs](https://developers.google.com/apps-script/guides/services/quotas) | Easiest if the whole automation is written in Apps Script. No app password needed. |

## 6. LLM scoring

| Option | Verified limits | Caveats |
| --- | --- | --- |
| Gemini API free tier | Several models list free input and output, including gemini-3.5-flash-lite, gemini-3.1-flash-lite, and gemini-3.8-flash. Limits are per project and per model, measured in requests/minute, tokens/minute, and requests/day; daily quotas reset at midnight Pacific Time. Check the actual numbers in Google AI Studio. [Pricing](https://aistudio.google.com/docs/pricing), [limits](https://aistudio.google.com/docs/rate-limits) | Free-tier content is used to improve Google's products. Newer top-tier models may not be available on the free tier. Send only public job text. |
| Gemini API paid tier (optional) | gemini-3.5-flash-lite: **$0.30 per 1M input tokens** and **$2.50 per 1M output tokens**, including thinking tokens. Paid-tier content is not used to improve products. Upgrading requires billing. | Use only if explicitly enabled, with a spending cap. |
| Groq | Groq has a free tier and a Developer tier that requires a payment method. The published rate-limit page lists, for gpt-oss-20b and gpt-oss-120b, 10 requests/minute, 100 requests/day, 8K tokens/minute, and 200K tokens/day, and describes these as base limits for the Developer plan. Free-account limits were not separately verified. [Limits](https://console.groq.com/docs/rate-limits), [billing](https://console.groq.com/docs/billing-faqs) | Alternative provider. Check the limits shown in your own console. |
| Ollama | Free local inference; local prompts stay on your computer. Local API defaults to localhost:11434. [Docs](https://docs.ollama.com/faq) | Speed depends on your hardware. GitHub Actions is not connected to your laptop, so running a model inside Actions would require downloading it on every run and consume minutes. |

**Paid-cost illustration:** If 20 jobs/day use about 700 input tokens and 150 output tokens each, 30 days is about 420,000 input tokens and 90,000 output tokens. At the paid price above, that is about **$0.35/month**. This is an estimate, not a measured cost.

Keep the free tier as the default. Never switch to a paid provider automatically when the free quota is exhausted.

## 7. Not verified

- Account-specific Gemini and Groq free quotas, because those require a logged-in account.
- Numeric rate limits for Remote OK, Working Nomads, We Work Remotely, and most ATS APIs.
- Whether email delivery through Gmail works from this future workflow; no email was sent during research.
- Climatebase content and terms, because its site returned a security check.
- The exact numeric window of Arbeitnow's rate-limit header.
