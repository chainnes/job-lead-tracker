export const STATUSES = ["New", "Interested", "Applied", "Interview", "Rejected", "Skipped"] as const;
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
};

export type LeadsPayload = {
  generated_at: string | null;
  leads: Lead[];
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
  };
}
