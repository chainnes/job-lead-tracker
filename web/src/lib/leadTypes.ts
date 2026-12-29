export const STATUSES = ["New", "Interested", "Applied", "Interview", "Rejected", "Skipped"] as const;
export type LeadStatus = (typeof STATUSES)[number];

export type LeadRecord = {
  id: string;
  source: string;
  title: string;
  company: string;
  url: string;
  location: string;
  employment_type: string;
  salary: string;
  schedule: string;
  status_bucket: string;
  score: number;
  excerpt: string;
  attribution: string;
  posted_at: string | null;
  llm_summary: string | null;
};

export type LeadsFile = {
  generated_at: string | null;
  emailed: boolean;
  matches: LeadRecord[];
  review: LeadRecord[];
  sources: { name: string; count: number; error: string | null; skipped: boolean }[];
};

export function isLeadStatus(value: string): value is LeadStatus {
  return (STATUSES as readonly string[]).includes(value);
}

export function safeHttpUrl(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    return "#";
  }
  return "#";
}
