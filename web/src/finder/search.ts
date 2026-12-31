import companies from "../../../config/finder-companies.json";
import {
  categoryQuery,
  dedupeKey,
  regionOf,
  safeUrl,
  stripHtml,
  workplaceOf,
  type FinderJob,
  type SourceCount,
} from "../../shared/finder";

const TIMEOUT_MS = 8000;
const UA = "job-lead-tracker/1.0 (personal job search; https://job-lead-tracker.pages.dev)";

export type FinderEnv = {
  CACHE?: KVNamespace;
  JSEARCH_RAPIDAPI_KEY?: string;
  ADZUNA_APP_ID?: string;
  ADZUNA_APP_KEY?: string;
  JOOBLE_API_KEY?: string;
  CAREERJET_AFFID?: string;
  SERPAPI_KEY?: string;
  USAJOBS_API_KEY?: string;
  USAJOBS_EMAIL?: string;
};

type RawJob = Partial<FinderJob> & { title?: string; company?: string; url?: string; source: string };

async function getJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetch(url, {
    ...init,
    headers: { "user-agent": UA, accept: "application/json, application/rss+xml, text/xml, */*", ...(init.headers || {}) },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get("content-type") || "";
  if (type.includes("json") || url.includes("format=json") || init.method === "POST") return response.json();
  return response.text();
}

function normalizeDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const numeric = Number(value);
  const date = Number.isFinite(numeric) && numeric > 1000000000
    ? new Date(numeric > 100000000000 ? numeric : numeric * 1000)
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function job(raw: RawJob): FinderJob | null {
  const title = stripHtml(raw.title || "", 180);
  const url = safeUrl(raw.url || "");
  if (!title || !url) return null;
  const location = stripHtml(raw.location || "", 180);
  const description = stripHtml(raw.description || "", 2500);
  const blob = `${title} ${location} ${description} ${raw.workplace || ""}`;
  return {
    id: `${raw.source}:${url}`.slice(0, 500),
    title,
    company: stripHtml(raw.company || "Company not listed", 120),
    source: raw.source,
    url,
    location: location || "Location not listed",
    workplace: raw.workplace || workplaceOf(blob),
    region: raw.region || regionOf(`${location} ${description}`),
    contract: stripHtml(raw.contract || "", 40) || "unknown",
    salary: stripHtml(raw.salary || "", 80),
    salaryMin: typeof raw.salaryMin === "number" ? raw.salaryMin : null,
    currency: (raw.currency || "").toUpperCase().slice(0, 3),
    postedAt: normalizeDate(raw.postedAt),
    tags: (raw.tags || []).map((tag) => stripHtml(String(tag), 40)).filter(Boolean).slice(0, 6),
    description,
  };
}

function hasWord(text: string, word: string): boolean {
  return new RegExp(`(?:^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:$|[^a-z0-9])`).test(text);
}

function matchesQuery(jobItem: FinderJob, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter((word) => word.length > 1 && word !== "remote" && word !== "and");
  if (!words.length) return true;
  const title = `${jobItem.title} ${jobItem.tags.join(" ")}`.toLowerCase();
  if (words.some((word) => hasWord(title, word))) return true;
  const text = `${jobItem.company} ${jobItem.description}`.toLowerCase();
  return words.filter((word) => hasWord(text, word)).length >= Math.min(2, words.length);
}

function rssItems(xml: string): { title: string; link: string; description: string; date: string }[] {
  const items = xml.split(/<item[\s>]/i).slice(1, 40);
  return items.map((item) => ({
    title: textBetween(item, "title"),
    link: textBetween(item, "link") || textBetween(item, "guid"),
    description: textBetween(item, "description"),
    date: textBetween(item, "pubDate"),
  }));
}

function textBetween(xml: string, tag: string): string {
  const match = xml.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? match[1].replace(/<!\[CDATA\[|\]\]>/g, "").trim() : "";
}

async function remotive(query: string): Promise<FinderJob[]> {
  const data = (await getJson(`https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query)}&limit=40`)) as {
    jobs?: Record<string, unknown>[];
  };
  return (data.jobs || []).slice(0, 40).map((row) =>
    job({
      source: "Remotive",
      title: String(row.title || ""),
      company: String(row.company_name || ""),
      url: String(row.url || ""),
      location: String(row.candidate_required_location || "Remote"),
      description: String(row.description || ""),
      salary: String(row.salary || ""),
      contract: String(row.job_type || ""),
      postedAt: String(row.publication_date || "") || null,
      tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
      workplace: "remote",
    }),
  ).filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
}

async function remoteOk(query: string): Promise<FinderJob[]> {
  const data = (await getJson("https://remoteok.com/api")) as Record<string, unknown>[];
  return (Array.isArray(data) ? data : [])
    .filter((row) => row && row.id)
    .slice(0, 80)
    .map((row) =>
      job({
        source: "Remote OK",
        title: String(row.position || row.title || ""),
        company: String(row.company || ""),
        url: String(row.url || row.apply_url || ""),
        location: String(row.location || "Remote"),
        description: String(row.description || ""),
        salary: row.salary_min ? `${row.salary_min}-${row.salary_max || row.salary_min}` : "",
        salaryMin: typeof row.salary_min === "number" ? row.salary_min : null,
        currency: "USD",
        postedAt: String(row.date || "") || null,
        tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
        workplace: "remote",
      }),
    )
    .filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
}

async function jobicy(query: string): Promise<FinderJob[]> {
  const data = (await getJson(`https://jobicy.com/api/jobs?count=50&tag=${encodeURIComponent(query)}`)) as {
    jobs?: Record<string, unknown>[];
  };
  return (data.jobs || []).slice(0, 40).map((row) =>
    job({
      source: "Jobicy",
      title: String(row.jobTitle || ""),
      company: String(row.companyName || ""),
      url: String(row.url || ""),
      location: String(row.jobGeo || "Remote"),
      description: String(row.jobDescription || row.jobExcerpt || ""),
      salary: row.salaryMin ? `${row.salaryMin}-${row.salaryMax || ""} ${row.salaryCurrency || ""}` : "",
      salaryMin: typeof row.salaryMin === "number" ? row.salaryMin : null,
      currency: String(row.salaryCurrency || ""),
      contract: String(row.jobType || ""),
      postedAt: String(row.pubDate || "") || null,
      workplace: "remote",
    }),
  ).filter((item): item is FinderJob => Boolean(item));
}

async function himalayas(query: string): Promise<FinderJob[]> {
  const data = (await getJson(
    `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(query)}&country=PH`,
  )) as { jobs?: Record<string, unknown>[] };
  return (data.jobs || []).slice(0, 20).map((row) =>
    job({
      source: "Himalayas",
      title: String(row.title || ""),
      company: String(row.companyName || ""),
      url: String(row.applicationLink || row.guid || ""),
      location: Array.isArray(row.locationRestrictions) ? row.locationRestrictions.join(", ") || "Worldwide" : "Remote",
      description: String(row.description || row.excerpt || ""),
      salary: row.minSalary ? `${row.minSalary}-${row.maxSalary || ""} ${row.currency || ""}` : "",
      salaryMin: typeof row.minSalary === "number" ? row.minSalary : null,
      currency: String(row.currency || ""),
      contract: String(row.employmentType || ""),
      postedAt: String(row.pubDate || "") || null,
      workplace: "remote",
    }),
  ).filter((item): item is FinderJob => Boolean(item));
}

async function arbeitnow(query: string): Promise<FinderJob[]> {
  const data = (await getJson("https://www.arbeitnow.com/api/job-board-api")) as { data?: Record<string, unknown>[] };
  return (data.data || [])
    .slice(0, 80)
    .map((row) =>
      job({
        source: "Arbeitnow",
        title: String(row.title || ""),
        company: String(row.company_name || ""),
        url: String(row.url || ""),
        location: String(row.location || ""),
        description: String(row.description || ""),
        contract: Array.isArray(row.job_types) ? row.job_types.join(", ") : "",
        postedAt: row.created_at ? new Date(Number(row.created_at) * 1000).toISOString() : null,
        tags: Array.isArray(row.tags) ? row.tags.map(String) : [],
        workplace: row.remote ? "remote" : workplaceOf(String(row.location || "")),
      }),
    )
    .filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
}

async function weWorkRemotely(query: string): Promise<FinderJob[]> {
  const xml = String(await getJson("https://weworkremotely.com/remote-jobs.rss"));
  return rssItems(xml)
    .map((item) =>
      job({
        source: "We Work Remotely",
        title: item.title,
        company: item.title.includes(":") ? item.title.split(":")[0] : "We Work Remotely",
        url: item.link,
        location: "Remote",
        description: item.description,
        postedAt: item.date || null,
        workplace: "remote",
      }),
    )
    .filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
}

async function workingNomads(query: string): Promise<FinderJob[]> {
  const data = (await getJson("https://www.workingnomads.com/api/exposed_jobs/")) as Record<string, unknown>[];
  return (Array.isArray(data) ? data : [])
    .slice(0, 40)
    .map((row) =>
      job({
        source: "Working Nomads",
        title: String(row.title || ""),
        company: String(row.company_name || ""),
        url: String(row.url || ""),
        location: String(row.location || "Remote"),
        description: String(row.description || ""),
        postedAt: String(row.pub_date || "") || null,
        tags: String(row.tags || "").split(",").map((tag) => tag.trim()).filter(Boolean),
        workplace: "remote",
      }),
    )
    .filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
}

async function muse(query: string): Promise<FinderJob[]> {
  const data = (await getJson(
    "https://www.themuse.com/api/public/jobs?page=1&descending=true",
  )) as { results?: Record<string, unknown>[] };
  return (data.results || []).slice(0, 20).map((row) => {
    const refs = row.refs as { landing_page?: string } | undefined;
    const company = row.company as { name?: string } | undefined;
    const locations = Array.isArray(row.locations) ? row.locations.map((item) => String((item as { name?: string }).name || "")) : [];
    return job({
      source: "The Muse",
      title: String(row.name || ""),
      company: String(company?.name || ""),
      url: String(refs?.landing_page || ""),
      location: locations.join(", "),
      description: String(row.contents || ""),
      postedAt: String(row.publication_date || "") || null,
      contract: String((row.type as string) || ""),
    });
  }).filter((item): item is FinderJob => Boolean(item));
}

async function hackerNews(query: string): Promise<FinderJob[]> {
  const search = (await getJson(
    "https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&hitsPerPage=1",
  )) as { hits?: { objectID?: string }[] };
  const id = search.hits?.[0]?.objectID;
  if (!id) return [];
  const thread = (await getJson(`https://hn.algolia.com/api/v1/items/${id}`)) as {
    children?: { id?: number; text?: string; created_at?: string }[];
  };
  return (thread.children || [])
    .slice(0, 80)
    .map((comment) => {
      const text = stripHtml(comment.text || "", 500);
      const title = text.split(/[.|]/)[0]?.slice(0, 120) || "HN hiring post";
      return job({
        source: "HN Who is hiring",
        title,
        company: text.split("|")[0]?.slice(0, 80) || "Hacker News",
        url: `https://news.ycombinator.com/item?id=${comment.id}`,
        location: text,
        description: text,
        postedAt: comment.created_at || null,
      });
    })
    .filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
}

async function boards(query: string): Promise<FinderJob[]> {
  const tasks: Promise<FinderJob[]>[] = [];
  for (const slug of companies.greenhouse.slice(0, 3)) {
    tasks.push(
      getJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs`).then((data) => {
        const jobs = (data as { jobs?: Record<string, unknown>[] }).jobs || [];
        return jobs.slice(0, 30).map((row) =>
          job({
            source: "Greenhouse",
            title: String(row.title || ""),
            company: slug,
            url: String(row.absolute_url || ""),
            location: String((row.location as { name?: string } | undefined)?.name || ""),
            description: String(row.content || ""),
            postedAt: String(row.updated_at || "") || null,
          }),
        ).filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
      }),
    );
  }
  for (const slug of companies.lever.slice(0, 1)) {
    tasks.push(
      getJson(`https://api.lever.co/v0/postings/${slug}?mode=json`).then((data) => {
        const jobs = Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
        return jobs.slice(0, 30).map((row) =>
          job({
            source: "Lever",
            title: String(row.text || ""),
            company: slug,
            url: String(row.hostedUrl || row.applyUrl || ""),
            location: String((row.categories as { location?: string } | undefined)?.location || ""),
            description: String(row.descriptionPlain || row.description || ""),
            contract: String((row.categories as { commitment?: string } | undefined)?.commitment || ""),
            postedAt: row.createdAt ? new Date(Number(row.createdAt)).toISOString() : null,
          }),
        ).filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
      }),
    );
  }
  for (const slug of companies.ashby.slice(0, 2)) {
    tasks.push(
      getJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`).then((data) => {
        const jobs = (data as { jobs?: Record<string, unknown>[] }).jobs || [];
        return jobs.slice(0, 30).map((row) =>
          job({
            source: "Ashby",
            title: String(row.title || ""),
            company: slug,
            url: String(row.jobUrl || row.applyUrl || ""),
            location: String(row.location || ""),
            description: String(row.descriptionPlain || ""),
            contract: String(row.employmentType || ""),
            postedAt: String(row.publishedAt || "") || null,
            workplace: row.isRemote ? "remote" : workplaceOf(String(row.location || "")),
          }),
        ).filter((item): item is FinderJob => item !== null && matchesQuery(item, query));
      }),
    );
  }
  const settled = await Promise.allSettled(tasks);
  return settled.flatMap((result) => (result.status === "fulfilled" ? result.value : []));
}

async function optionalSources(query: string, env: FinderEnv): Promise<{ jobs: FinderJob[]; counts: SourceCount[] }> {
  const jobs: FinderJob[] = [];
  const counts: SourceCount[] = [];
  const runners: { source: string; enabled: boolean; run: () => Promise<FinderJob[]> }[] = [
    {
      source: "JSearch",
      enabled: Boolean(env.JSEARCH_RAPIDAPI_KEY),
      run: async () => {
        const data = (await getJson(`https://jsearch.p.rapidapi.com/search?query=${encodeURIComponent(query)}&page=1&num_pages=1`, {
          headers: { "X-RapidAPI-Key": env.JSEARCH_RAPIDAPI_KEY || "", "X-RapidAPI-Host": "jsearch.p.rapidapi.com" },
        })) as { data?: Record<string, unknown>[] };
        return (data.data || []).slice(0, 20).map((row) =>
          job({
            source: "JSearch",
            title: String(row.job_title || ""),
            company: String(row.employer_name || ""),
            url: String(row.job_apply_link || row.job_google_link || ""),
            location: [row.job_city, row.job_country].filter(Boolean).join(", "),
            description: String(row.job_description || ""),
            contract: String(row.job_employment_type || ""),
            postedAt: String(row.job_posted_at_datetime_utc || "") || null,
            workplace: row.job_is_remote ? "remote" : "unknown",
            salaryMin: typeof row.job_min_salary === "number" ? row.job_min_salary : null,
            currency: String(row.job_salary_currency || ""),
          }),
        ).filter((item): item is FinderJob => Boolean(item));
      },
    },
    {
      source: "Adzuna",
      enabled: Boolean(env.ADZUNA_APP_ID && env.ADZUNA_APP_KEY),
      run: async () => {
        const data = (await getJson(
          `https://api.adzuna.com/v1/api/jobs/ph/search/1?app_id=${env.ADZUNA_APP_ID}&app_key=${env.ADZUNA_APP_KEY}&what=${encodeURIComponent(query)}&results_per_page=20`,
        )) as { results?: Record<string, unknown>[] };
        return (data.results || []).map((row) =>
          job({
            source: "Adzuna",
            title: String(row.title || ""),
            company: String((row.company as { display_name?: string } | undefined)?.display_name || ""),
            url: String(row.redirect_url || ""),
            location: String((row.location as { display_name?: string } | undefined)?.display_name || ""),
            description: String(row.description || ""),
            salaryMin: typeof row.salary_min === "number" ? row.salary_min : null,
            salary: row.salary_min ? String(row.salary_min) : "",
            postedAt: String(row.created || "") || null,
          }),
        ).filter((item): item is FinderJob => Boolean(item));
      },
    },
    {
      source: "Jooble",
      enabled: Boolean(env.JOOBLE_API_KEY),
      run: async () => {
        const data = (await getJson(`https://jooble.org/api/${env.JOOBLE_API_KEY}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ keywords: query, page: 1 }),
        })) as { jobs?: Record<string, unknown>[] };
        return (data.jobs || []).slice(0, 20).map((row) =>
          job({
            source: "Jooble",
            title: String(row.title || ""),
            company: String(row.company || ""),
            url: String(row.link || ""),
            location: String(row.location || ""),
            description: String(row.snippet || ""),
            salary: String(row.salary || ""),
            contract: String(row.type || ""),
            postedAt: String(row.updated || "") || null,
          }),
        ).filter((item): item is FinderJob => Boolean(item));
      },
    },
    {
      source: "Careerjet",
      enabled: Boolean(env.CAREERJET_AFFID),
      run: async () => {
        const data = (await getJson(
          `https://public.api.careerjet.net/search?keywords=${encodeURIComponent(query)}&affid=${env.CAREERJET_AFFID}&user_ip=1.1.1.1&user_agent=${encodeURIComponent(UA)}&locale_code=en_PH`,
        )) as { jobs?: Record<string, unknown>[] };
        return (data.jobs || []).slice(0, 20).map((row) =>
          job({
            source: "Careerjet",
            title: String(row.title || ""),
            company: String(row.company || ""),
            url: String(row.url || ""),
            location: String(row.locations || ""),
            description: String(row.description || ""),
            salary: String(row.salary || ""),
            postedAt: String(row.date || "") || null,
          }),
        ).filter((item): item is FinderJob => Boolean(item));
      },
    },
    {
      source: "SerpAPI",
      enabled: Boolean(env.SERPAPI_KEY),
      run: async () => {
        const data = (await getJson(
          `https://serpapi.com/search.json?engine=google_jobs&q=${encodeURIComponent(query)}&api_key=${env.SERPAPI_KEY}`,
        )) as { jobs_results?: Record<string, unknown>[] };
        return (data.jobs_results || []).slice(0, 20).map((row) =>
          job({
            source: "SerpAPI",
            title: String(row.title || ""),
            company: String(row.company_name || ""),
            url: String((row.share_link as string) || (row.related_links as { link?: string }[] | undefined)?.[0]?.link || ""),
            location: String(row.location || ""),
            description: String(row.description || ""),
            postedAt: String((row.detected_extensions as { posted_at?: string } | undefined)?.posted_at || "") || null,
          }),
        ).filter((item): item is FinderJob => Boolean(item));
      },
    },
    {
      source: "USAJobs",
      enabled: Boolean(env.USAJOBS_API_KEY),
      run: async () => {
        const data = (await getJson(`https://data.usajobs.gov/api/search?Keyword=${encodeURIComponent(query)}&ResultsPerPage=20`, {
          headers: {
            "Authorization-Key": env.USAJOBS_API_KEY || "",
            "User-Agent": env.USAJOBS_EMAIL || "job-lead-tracker@example.com",
          },
        })) as { SearchResult?: { SearchResultItems?: { MatchedObjectDescriptor?: Record<string, unknown> }[] } };
        return (data.SearchResult?.SearchResultItems || []).map((row) => {
          const item = row.MatchedObjectDescriptor || {};
          const pay = Array.isArray(item.PositionRemuneration) ? (item.PositionRemuneration[0] as { MinimumRange?: string }) : {};
          return job({
            source: "USAJobs",
            title: String(item.PositionTitle || ""),
            company: String(item.OrganizationName || ""),
            url: String(item.PositionURI || ""),
            location: String(item.PositionLocationDisplay || ""),
            description: String(item.QualificationSummary || ""),
            salaryMin: pay.MinimumRange ? Number(pay.MinimumRange) : null,
            currency: "USD",
            postedAt: String(item.PublicationStartDate || "") || null,
          });
        }).filter((item): item is FinderJob => Boolean(item));
      },
    },
  ];

  await Promise.all(
    runners.map(async (runner) => {
      if (!runner.enabled) {
        counts.push({ source: runner.source, count: 0, status: "skipped", detail: "No API key" });
        return;
      }
      try {
        const found = await runner.run();
        jobs.push(...found);
        counts.push({ source: runner.source, count: found.length, status: "ok" });
      } catch (error) {
        counts.push({ source: runner.source, count: 0, status: "error", detail: error instanceof Error ? error.message : "failed" });
      }
    }),
  );
  return { jobs, counts };
}

function score(job: FinderJob, words: string[]): number {
  const title = job.title.toLowerCase();
  const text = `${title} ${job.description}`.toLowerCase();
  return words.reduce((sum, word) => sum + (hasWord(title, word) ? 3 : hasWord(text, word) ? 1 : 0), 0);
}

export async function searchJobs(query: string, category: string, env: FinderEnv): Promise<{ jobs: FinderJob[]; counts: SourceCount[]; cached: boolean }> {
  const search = categoryQuery(category, query);
  const cacheKey = `finder:v3:${search.toLowerCase()}`;
  if (env.CACHE) {
    const cached = await env.CACHE.get(cacheKey, "json");
    if (cached && typeof cached === "object") {
      const payload = cached as { jobs: FinderJob[]; counts: SourceCount[] };
      return { jobs: payload.jobs || [], counts: payload.counts || [], cached: true };
    }
  }

  const sources: { source: string; run: () => Promise<FinderJob[]> }[] = [
    { source: "Remotive", run: () => remotive(search) },
    { source: "Remote OK", run: () => remoteOk(search) },
    { source: "Jobicy", run: () => jobicy(search) },
    { source: "Himalayas", run: () => himalayas(search) },
    { source: "Arbeitnow", run: () => arbeitnow(search) },
    { source: "We Work Remotely", run: () => weWorkRemotely(search) },
    { source: "Working Nomads", run: () => workingNomads(search) },
    { source: "The Muse", run: () => muse(search) },
    { source: "HN Who is hiring", run: () => hackerNews(search) },
    { source: "Company boards", run: () => boards(search) },
  ];

  const counts: SourceCount[] = [];
  const collected: FinderJob[] = [];
  await Promise.all(
    sources.map(async (source) => {
      try {
        const found = await source.run();
        collected.push(...found);
        counts.push({ source: source.source, count: found.length, status: "ok" });
      } catch (error) {
        counts.push({ source: source.source, count: 0, status: "error", detail: error instanceof Error ? error.message : "failed" });
      }
    }),
  );
  const optional = await optionalSources(search, env);
  collected.push(...optional.jobs);
  counts.push(...optional.counts);

  const seen = new Set<string>();
  const words = search.toLowerCase().split(/\s+/).filter((word) => word.length > 2);
  collected.sort((a, b) => score(b, words) - score(a, words));
  const jobs: FinderJob[] = [];
  for (const item of collected) {
    const key = dedupeKey(item);
    const titleKey = `${item.company.toLowerCase()}|${item.title.toLowerCase()}`;
    if (seen.has(key) || seen.has(titleKey)) continue;
    seen.add(key);
    seen.add(titleKey);
    jobs.push(item);
    if (jobs.length >= 80) break;
  }

  if (env.CACHE) {
    await env.CACHE.put(cacheKey, JSON.stringify({ jobs, counts }), { expirationTtl: 3 * 60 * 60 });
  }
  return { jobs, counts, cached: false };
}
