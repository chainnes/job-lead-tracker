import type { FinderJob } from "./finder";

export const SHEET_COLUMNS = [
  "Rank",
  "Title",
  "Company",
  "Link",
  "Source",
  "Pay",
  "Contract Type",
  "Hours / Shift (PHT)",
  "Remote Eligibility",
  "How to Apply",
  "Closing Date",
  "Posted Date",
  "Fit Score",
  "Fit Reason",
  "Hire-Speed Score",
  "Long Shot",
  "Long Shot Reason",
  "Applied",
  "Status",
  "How to Prepare",
] as const;

export type SheetRow = Record<(typeof SHEET_COLUMNS)[number], string>;

export type Profile = {
  cvText: string;
  roles: string;
  location: string;
  timezone: string;
  currency: string;
  workType: string;
};

const ZONE_OFFSETS: Record<string, number> = {
  UTC: 0,
  GMT: 0,
  PHT: 8,
  PST: -8,
  PDT: -7,
  EST: -5,
  EDT: -4,
  CST: -6,
  CET: 1,
  CEST: 2,
  IST: 5.5,
  SGT: 8,
  AEST: 10,
};

export function todayStamp(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function shiftToPht(text: string): string {
  const blob = text.replace(/\s+/g, " ");
  const match = blob.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(?:-|to|–)\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*(UTC|GMT|PHT|PST|PDT|EST|EDT|CST|CET|CEST|IST|SGT|AEST)\b/i);
  if (!match) {
    if (/\basync|flexible|output[- ]based\b/i.test(blob)) return "Flexible or async";
    const zone = blob.match(/\b(UTC|GMT|PHT|PST|PDT|EST|EDT|CST|CET|CEST|IST|SGT|AEST)\b/i);
    return zone ? `Timezone mentioned: ${zone[1].toUpperCase()}` : "Not stated";
  }
  const zone = match[7].toUpperCase();
  const offset = ZONE_OFFSETS[zone] ?? 0;
  const start = toHour(match[1], match[3]) + (8 - offset);
  const end = toHour(match[4], match[6] || match[3]) + (8 - offset);
  return `${formatHour(start)}-${formatHour(end)} PHT`;
}

function toHour(hourText: string, meridiem?: string): number {
  let hour = Number(hourText);
  const suffix = (meridiem || "").toLowerCase();
  if (suffix === "pm" && hour < 12) hour += 12;
  if (suffix === "am" && hour === 12) hour = 0;
  return hour;
}

function formatHour(hour: number): string {
  const normalized = ((hour % 24) + 24) % 24;
  const whole = Math.floor(normalized);
  const minutes = Math.round((normalized - whole) * 60);
  return `${String(whole).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

export function profileWords(profile: Profile): string[] {
  return `${profile.roles} ${profile.cvText}`.toLowerCase().split(/[^a-z0-9+#.]+/).filter((word) => word.length > 2);
}

export function scoreJob(job: FinderJob, profile: Profile, foundOn: string): SheetRow {
  const words = profileWords(profile);
  const text = `${job.title} ${job.description} ${job.tags.join(" ")}`.toLowerCase();
  const hits = [...new Set(words.filter((word) => text.includes(word)))];
  const fit = Math.max(1, Math.min(10, 3 + Math.min(7, hits.length)));
  const required = [...text.matchAll(/\b(\d+)\+?\s+years?\b/g)].map((match) => Number(match[1]));
  const yearsNeeded = required.length ? Math.max(...required) : 0;
  const profileYears = Number((profile.cvText.match(/(\d+)\+?\s*(?:years|yrs)/i) || [])[1] || 0);
  const missing = ["kubernetes", "salesforce", "sap", "german", "japanese"].filter((skill) => text.includes(skill) && !profile.cvText.toLowerCase().includes(skill));
  const longShot = (yearsNeeded >= 8 && profileYears > 0 && profileYears + 1 < yearsNeeded) || missing.length > 0 || fit <= 3;
  const posted = job.postedAt ? new Date(job.postedAt) : null;
  const ageDays = posted && !Number.isNaN(posted.getTime()) ? (Date.now() - posted.getTime()) / 86400000 : 30;
  const applicants = Number((job.description.match(/(\d+)\s+applicants?/i) || [])[1] || 0);
  let hire = 40;
  if (ageDays <= 1) hire += 30;
  else if (ageDays <= 7) hire += 18;
  else if (ageDays <= 30) hire += 8;
  if (/contract|part[- ]time|freelance/i.test(`${job.contract} ${job.title}`)) hire += 10;
  if (job.salary) hire += 8;
  if (applicants > 80) hire -= 15;
  hire = Math.max(1, Math.min(100, hire));
  const tools = hits.slice(0, 3);
  return {
    Rank: "",
    Title: job.title,
    Company: job.company,
    Link: job.url,
    Source: job.source,
    Pay: job.salary || "Not stated",
    "Contract Type": job.contract && job.contract !== "unknown" ? job.contract : "Not stated",
    "Hours / Shift (PHT)": shiftToPht(`${job.description} ${job.location}`),
    "Remote Eligibility": eligibility(job),
    "How to Apply": job.url,
    "Closing Date": closingDate(job.description) || "Not stated",
    "Posted Date": job.postedAt ? job.postedAt.slice(0, 10) : "Not stated",
    "Fit Score": String(fit),
    "Fit Reason": hits.length ? `Matches ${hits.slice(0, 4).join(", ")}.` : "Few profile keywords appear in this posting.",
    "Hire-Speed Score": String(hire),
    "Long Shot": longShot ? "Yes" : "No",
    "Long Shot Reason": longShot
      ? missing.length
        ? `Asks for ${missing.join(", ")}, which is not in the profile.`
        : yearsNeeded
          ? `Asks for about ${yearsNeeded} years of experience.`
          : "The posting asks for more than the profile shows."
      : "",
    Applied: "No",
    Status: `New – found ${foundOn}`,
    "How to Prepare": [
      tools.length ? `Brush up on ${tools.join(", ")}.` : "Review the tools named in the posting.",
      "Prepare one project that shows the same work.",
      `Likely question: How would you handle the main task in ${job.title}?`,
    ].join(" "),
  };
}

function eligibility(job: FinderJob): string {
  if (job.region === "ph") return "Philippines named";
  if (job.region === "worldwide") return "Worldwide";
  if (job.region === "apac") return "APAC";
  if (job.workplace === "remote") return "Remote, eligibility not stated";
  return job.location || "Not stated";
}

function closingDate(text: string): string {
  const match = text.match(/\b(?:closing|deadline|apply by)[:\s]+([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})/i);
  return match ? match[1] : "";
}

export function csvEscape(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function toCsv(rows: SheetRow[]): string {
  const lines = [SHEET_COLUMNS.join(",")];
  for (const row of rows) lines.push(SHEET_COLUMNS.map((column) => csvEscape(row[column] || "")).join(","));
  return `\uFEFF${lines.join("\n")}\n`;
}

export function fileStem(query: string, day = todayStamp()): string {
  const slug = query.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "jobs";
  return `jobs-${slug}-${day}`;
}
