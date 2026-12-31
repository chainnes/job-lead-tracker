export const STATUSES = ["New", "Saved", "Applied", "Rejected"] as const;
export type LeadStatus = (typeof STATUSES)[number];

export const MAX_NOTES = 2000;

export type Lead = {
  id: string;
  source: string;
  title: string;
  company: string;
  url: string;
  location: string;
  employment_type: string;
  salary: string;
  schedule: string;
  bucket: "match" | "review";
  score: number;
  summary: string;
  reasons: string;
  attribution: string;
  collected_at: string;
  posted_at: string | null;
  closes_at: string | null;
  category: string;
  contract_type: string;
  eligibility: string;
  schedule_kind: string;
  pay_currency: string;
  pay_hourly_usd: number | null;
  pay_monthly_usd: number | null;
  hire_speed: number;
};

export type LeadsPayload = {
  generated_at: string | null;
  leads: Lead[];
  defaults?: Record<string, string>;
};

export type SavedLead = {
  lead_id: string;
  status: LeadStatus;
  notes: string;
  snapshot: Lead | null;
  updated_at: string;
};

export function isLeadStatus(value: unknown): value is LeadStatus {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

/** Old status names from earlier versions map onto the current four. */
export function normalizeStatus(value: unknown): LeadStatus {
  if (value === "Interested" || value === "Interview") return "Saved";
  if (value === "Skipped") return "Rejected";
  return isLeadStatus(value) ? value : "New";
}

export function safeHttpUrl(url: unknown): string {
  if (typeof url !== "string") return "";
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : "";
  } catch {
    return "";
  }
}

function text(value: unknown, max = 300): string {
  return typeof value === "string" ? value.slice(0, max) : "";
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Keep only known fields, with bounded lengths. */
export function cleanLead(raw: Record<string, unknown>): Lead {
  return {
    id: text(raw.id, 600),
    source: text(raw.source, 60),
    title: text(raw.title),
    company: text(raw.company),
    url: safeHttpUrl(text(raw.url, 1000)),
    location: text(raw.location, 600),
    employment_type: text(raw.employment_type, 100),
    salary: text(raw.salary, 150),
    schedule: text(raw.schedule),
    bucket: raw.bucket === "match" ? "match" : "review",
    score: typeof raw.score === "number" && Number.isFinite(raw.score) ? raw.score : 0,
    summary: text(raw.summary, 600),
    reasons: text(raw.reasons, 400),
    attribution: text(raw.attribution, 80),
    collected_at: text(raw.collected_at, 40),
    posted_at: text(raw.posted_at, 40) || null,
    closes_at: text(raw.closes_at, 40) || null,
    category: text(raw.category, 40) || "other",
    contract_type: text(raw.contract_type, 20) || "unknown",
    eligibility: text(raw.eligibility, 20) || "unknown",
    schedule_kind: text(raw.schedule_kind, 20) || "unknown",
    pay_currency: text(raw.pay_currency, 5),
    pay_hourly_usd: num(raw.pay_hourly_usd),
    pay_monthly_usd: num(raw.pay_monthly_usd),
    hire_speed: typeof raw.hire_speed === "number" ? raw.hire_speed : 0,
  };
}
