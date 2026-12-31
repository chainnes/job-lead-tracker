export const CATEGORIES = [
  "AI & Automation",
  "Workflow/No-code",
  "AI Implementation",
  "Creative Technologist",
  "GIS & Remote Sensing",
  "AR/VR",
  "IoT/Robotics",
  "Web Dev",
  "QA",
  "Support",
  "Any",
] as const;

export const DEFAULT_EXCLUDES = [
  "Data Analyst",
  "Data Scientist",
  "Business Insights",
  "Software Engineer",
  "Power Automate",
  "Junior",
];

export const DEFAULT_PROFILE =
  "AI & Automation Engineer, 8+ yrs PeopleSoft dev, QA, DevOps, telecom ops, analytics. Skills: Python, JS/TS, SQL, n8n, Apps Script, Cloudflare Workers AI, AWS Bedrock, Supabase. Prefers remote contract or part-time, dollar pay, PH day shift.";

export type FinderJob = {
  id: string;
  title: string;
  company: string;
  source: string;
  url: string;
  location: string;
  workplace: "remote" | "hybrid" | "onsite" | "unknown";
  region: "worldwide" | "apac" | "ph" | "other" | "unknown";
  contract: string;
  salary: string;
  salaryMin: number | null;
  currency: string;
  postedAt: string | null;
  tags: string[];
  description: string;
};

export type SourceCount = { source: string; count: number; status: "ok" | "skipped" | "error"; detail?: string };

export function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith("utm_") || key === "ref" || key === "source") parsed.searchParams.delete(key);
    }
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/$/, "")}${parsed.search}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

export function dedupeKey(job: Pick<FinderJob, "url" | "title" | "company">): string {
  const title = job.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const company = job.company.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  return `${normalizeUrl(job.url)}|${company}|${title}`;
}

export function stripHtml(value: string, max = 2500): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

export function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

export function workplaceOf(text: string): FinderJob["workplace"] {
  const value = text.toLowerCase();
  if (/\bhybrid\b/.test(value)) return "hybrid";
  if (/\b(on-?site|office)\b/.test(value) && !/\bremote\b/.test(value)) return "onsite";
  if (/\bremote\b|work from home|anywhere|worldwide/.test(value)) return "remote";
  return "unknown";
}

export function regionOf(text: string): FinderJob["region"] {
  const value = text.toLowerCase();
  if (/philippines|\bph\b|manila/.test(value)) return "ph";
  if (/apac|asia|southeast asia|asean/.test(value)) return "apac";
  if (/worldwide|anywhere|global|remote/.test(value)) return "worldwide";
  if (value.trim()) return "other";
  return "unknown";
}

export function deepLinks(query: string): { name: string; url: string }[] {
  const q = encodeURIComponent(query.trim() || "remote");
  return [
    { name: "LinkedIn", url: `https://www.linkedin.com/jobs/search/?keywords=${q}` },
    { name: "Indeed", url: `https://www.indeed.com/jobs?q=${q}` },
    { name: "Glassdoor", url: `https://www.glassdoor.com/Job/jobs.htm?sc.keyword=${q}` },
    { name: "OnlineJobs.ph", url: `https://www.onlinejobs.ph/jobseekers/jobsearch?jobkeyword=${q}` },
    { name: "JobStreet", url: `https://ph.jobstreet.com/jobs?keywords=${q}` },
  ];
}

export function categoryQuery(category: string, keywords: string): string {
  const extra: Record<string, string> = {
    "AI & Automation": "AI automation",
    "Workflow/No-code": "workflow automation n8n",
    "AI Implementation": "AI implementation",
    "Creative Technologist": "creative technologist",
    "GIS & Remote Sensing": "GIS remote sensing",
    "AR/VR": "AR VR",
    "IoT/Robotics": "IoT robotics",
    "Web Dev": "web developer",
    QA: "QA tester",
    Support: "technical support",
    Any: "",
  };
  return [keywords.trim(), extra[category] ?? ""].filter(Boolean).join(" ").trim() || "remote";
}
