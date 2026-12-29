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
  };
}

const leads = [
  ...(source.matches || []).map((raw) => convert(raw, "match")),
  ...(source.review || []).map((raw) => convert(raw, "review")),
].filter((lead) => lead.id && lead.title);

await mkdir("generated", { recursive: true });
await writeFile(
  "generated/leads.txt",
  JSON.stringify({ generated_at: source.generated_at ?? null, leads }),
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
await copyFile("client/styles.css", "generated/styles.txt");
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
