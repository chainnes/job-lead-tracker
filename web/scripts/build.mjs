// Builds dist/_worker.js for Cloudflare Pages (advanced mode).
// The pages, styles, browser script, and leads are all bundled inside _worker.js,
// so nothing is uploaded as a public static file and every request passes the
// sign-in check. Leads are serialized here to keep request CPU time low.
import { mkdir, readFile, writeFile, copyFile, rm } from "node:fs/promises";
import { build } from "esbuild";

const source = JSON.parse(await readFile(process.env.LEADS_FILE || "../data/leads.json", "utf8"));

const str = (value, max = 300) => (typeof value === "string" ? value.slice(0, max) : "");
const httpUrl = (value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
};

function convert(raw, bucket) {
  return {
    id: str(raw.id, 600),
    source: str(raw.source, 60),
    title: str(raw.title),
    company: str(raw.company),
    url: httpUrl(raw.url),
    location: str(raw.location, 600),
    employment_type: str(raw.employment_type, 100),
    salary: str(raw.salary, 150),
    schedule: str(raw.schedule),
    bucket,
    score: Number(raw.score) || 0,
    summary: str(raw.llm_summary || raw.excerpt, 600),
    reasons: bucket === "review" ? str((raw.reasons || []).join("; "), 400) : "",
    attribution: str(raw.attribution || raw.source, 80),
    collected_at: str(raw.collected_at || source.generated_at, 40),
    posted_at: str(raw.posted_at, 40) || null,
    closes_at: str(raw.closes_at, 40) || null,
    category: str(raw.category, 40) || "other",
    contract_type: str(raw.contract_type, 20) || "unknown",
    eligibility: str(raw.eligibility, 20) || "unknown",
    schedule_kind: str(raw.schedule_kind, 20) || "unknown",
    pay_currency: str(raw.pay_currency, 5),
    pay_hourly_usd: typeof raw.pay_hourly_usd === "number" ? raw.pay_hourly_usd : null,
    pay_monthly_usd: typeof raw.pay_monthly_usd === "number" ? raw.pay_monthly_usd : null,
    hire_speed: Number(raw.hire_speed) || 0,
  };
}

const leads = [
  ...(source.matches || []).map((raw) => convert(raw, "match")),
  ...(source.review || []).map((raw) => convert(raw, "review")),
].filter((lead) => lead.id && lead.title);

// Default dashboard filters come from config/preferences.yaml.
const prefs = await readFile("../config/preferences.yaml", "utf8");
const defaults = {};
const block = prefs.split(/^dashboard_defaults:\s*$/m)[1] || "";
for (const line of block.split("\n")) {
  if (!line.trim()) continue;
  if (!/^\s+\w+:/.test(line)) break;
  const match = line.match(/^\s+(\w+):\s*([^#]*)/);
  if (match) defaults[match[1] === "min_score" ? "minScore" : match[1]] = match[2].trim();
}
await mkdir("generated", { recursive: true });
await writeFile(
  "generated/leads.txt",
  JSON.stringify({ generated_at: source.generated_at ?? null, leads, defaults }),
);
await build({
  entryPoints: ["client/app.ts"],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  outfile: "generated/app.txt",
  logLevel: "warning",
});
await build({
  entryPoints: ["client/finder.ts"],
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2020",
  outfile: "generated/finder.txt",
  logLevel: "warning",
});
await copyFile("client/styles.css", "generated/styles.txt");
await copyFile("../docs/BRIEFING.md", "generated/briefing.txt");
await build({
  entryPoints: ["alerts/worker.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "dist-alerts/worker.js",
  logLevel: "warning",
});
await rm("dist", { recursive: true, force: true });
await build({
  entryPoints: ["src/index.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  loader: { ".txt": "text", ".html": "text" },
  outfile: "dist/_worker.js",
  logLevel: "warning",
});
// A harmless placeholder. It holds no job data.
await writeFile("dist/404.html", "<!doctype html><title>Not found</title><p>Not found</p>\n");
console.log(`Prepared ${leads.length} leads for the dashboard.`);
