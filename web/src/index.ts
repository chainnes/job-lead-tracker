import appJs from "../generated/app.txt";
import leadsJson from "../generated/leads.txt";
import finderJs from "../generated/finder.txt";
import finderHtml from "./pages/finder.html";
import styles from "../generated/styles.txt";
import dashboardHtml from "./pages/dashboard.html";
import loginHtml from "./pages/login.html";
import briefingMd from "../generated/briefing.txt";
import { cleanLead, MAX_NOTES, normalizeStatus, type Lead } from "../shared/leads";
import { isSignedIn, login, logout, MIN_PASSWORD_LENGTH } from "./auth";
import { deepLinks, safeUrl, stripHtml, type FinderJob } from "../shared/finder";
import { searchJobs, type FinderEnv } from "./finder/search";
import { rankJobs } from "./finder/rank";
import { alertsReady, cleanEmail, confirmLinks, hashToken, sendAlertEmail, type AlertEnv } from "./alerts";
import { askAi, keywordKit } from "./assistant";

interface AppEnv extends Omit<Env, "AUTH_ENABLED" | "DASHBOARD_PASSWORD"> {
  // "true" turns the password sign-in back on. Anything else leaves the dashboard open.
  AUTH_ENABLED?: string;
  DASHBOARD_PASSWORD?: string;
  JSEARCH_RAPIDAPI_KEY?: string;
  ADZUNA_APP_ID?: string;
  ADZUNA_APP_KEY?: string;
  JOOBLE_API_KEY?: string;
  CAREERJET_AFFID?: string;
  SERPAPI_KEY?: string;
  USAJOBS_API_KEY?: string;
  USAJOBS_EMAIL?: string;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  ALERT_TOKEN_SECRET?: string;
}

const MAX_BODY_BYTES = 200 * 1024;
const WRITE_WINDOW_SECONDS = 60;
const MAX_WRITES_PER_WINDOW = 60;

const SECURITY_HEADERS: Record<string, string> = {
  "cache-control": "private, no-store",
  "content-security-policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  "referrer-policy": "same-origin",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "x-robots-tag": "noindex, nofollow",
};

function respond(body: string | null, type: string, status = 200, extra: Record<string, string> = {}) {
  return new Response(body, {
    status,
    headers: { ...SECURITY_HEADERS, "content-type": `${type}; charset=utf-8`, ...extra },
  });
}

const html = (body: string, status = 200) => respond(body, "text/html", status);
const json = (data: unknown, status = 200) => respond(JSON.stringify(data), "application/json", status);
const redirect = (location: string, setCookie?: string) =>
  respond(null, "text/plain", 303, setCookie ? { location, "set-cookie": setCookie } : { location });

function loginPage(message = "", status = 200): Response {
  // `message` is always one of the fixed strings in this file.
  const note = message ? `<p class="error" role="alert">${message}</p>` : "";
  return html(loginHtml.replace("<!--message-->", note), status);
}

function lockedPage(): Response {
  return html(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Dashboard locked</title><link rel="stylesheet" href="/styles.css"></head>
<body><main class="shell narrow"><h1>Dashboard locked</h1><p class="lede">Sign-in has not been set up yet. The owner needs to add the <code>DASHBOARD_PASSWORD</code> secret (at least ${MIN_PASSWORD_LENGTH} characters) in Cloudflare and deploy again.</p></main></body></html>`,
    503,
  );
}

/** Read a small request body, refusing anything larger than the limit. */
async function readBody(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    all.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(all);
}

function sameOrigin(request: Request, url: URL): boolean {
  return request.headers.get("origin") === url.origin;
}

type Row = { lead_id: string; status: string; notes: string; snapshot: string; updated_at: string };

async function listSaved(db: D1Database, includeNotes: boolean): Promise<Response> {
  const { results } = await db
    .prepare("SELECT lead_id, status, notes, snapshot, updated_at FROM lead_status")
    .all<Row>();
  const saved = results.map((row) => {
    let snapshot: Lead | null = null;
    try {
      const parsed = cleanLead(JSON.parse(row.snapshot));
      snapshot = parsed.id && parsed.title ? parsed : null;
    } catch {
      snapshot = null;
    }
    // Notes are private. The public view only learns whether a note exists.
    return { ...row, status: normalizeStatus(row.status), notes: includeNotes ? row.notes : "", has_notes: row.notes.trim() !== "", snapshot };
  });
  return json({ saved });
}

/** Group IPv6 addresses by /64, since one client usually controls a whole /64. */
function clientId(request: Request): string {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = ip.includes("::")
    ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    : left;
  return groups.slice(0, 4).join(":");
}

/** Allow at most MAX_WRITES_PER_WINDOW saves per client per minute. */
async function withinWriteLimit(request: Request, db: D1Database): Promise<boolean> {
  const time = Math.floor(Date.now() / 1000);
  const cutoff = time - WRITE_WINDOW_SECONDS;
  const row = await db
    .prepare(
      `INSERT INTO write_limits (client, writes, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT (client) DO UPDATE SET
         writes = CASE WHEN window_start > ?3 THEN writes + 1 ELSE 1 END,
         window_start = CASE WHEN window_start > ?3 THEN window_start ELSE ?2 END
       RETURNING writes`,
    )
    .bind(clientId(request), time, cutoff)
    .first<{ writes: number }>();
  return (row?.writes ?? 1) <= MAX_WRITES_PER_WINDOW;
}

async function saveLead(request: Request, db: D1Database): Promise<Response> {
  const raw = await readBody(request);
  if (raw === null) return json({ error: "Request too large" }, 413);
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (!body || typeof body !== "object") return json({ error: "Invalid JSON" }, 400);

  const { leadId, status, notes, lead } = body;
  if (typeof leadId !== "string" || !leadId || leadId.length > 600) {
    return json({ error: "leadId is required" }, 400);
  }
  if (typeof status !== "string" || normalizeStatus(status) !== status) return json({ error: "Unknown status" }, 400);
  if (typeof notes !== "string" || notes.length > MAX_NOTES) {
    return json({ error: `Notes must be ${MAX_NOTES} characters or fewer` }, 400);
  }

  if (status === "New" && notes.trim() === "") {
    await db.prepare("DELETE FROM lead_status WHERE lead_id = ?1").bind(leadId).run();
    return json({ ok: true });
  }

  // Keep a copy of the lead so tracked applications stay visible after the
  // listing drops out of data/leads.json.
  const snapshot =
    lead && typeof lead === "object" ? cleanLead({ ...(lead as Record<string, unknown>), id: leadId }) : null;
  await db
    .prepare(
      `INSERT INTO lead_status (lead_id, status, notes, snapshot) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT (lead_id) DO UPDATE SET status = excluded.status, notes = excluded.notes,
         snapshot = CASE WHEN excluded.snapshot = '{}' THEN snapshot ELSE excluded.snapshot END,
         updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`,
    )
    .bind(leadId, status, notes, snapshot && snapshot.title ? JSON.stringify(snapshot) : "{}")
    .run();
  return json({ ok: true });
}

/** Prefer the lead list synced to D1 by the daily run; fall back to the bundled copy. */
async function leadsResponse(db: D1Database): Promise<Response> {
  try {
    const row = await db.prepare("SELECT payload FROM lead_feed WHERE id = 1").first<{ payload: string }>();
    if (row?.payload) return respond(row.payload, "application/json");
  } catch {
    // The table may not exist yet on a fresh database.
  }
  return respond(leadsJson, "application/json");
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

/** Minimal Markdown rendering for the briefing: headings, lists, tables, and paragraphs. */
function briefingPage(markdown: string): string {
  const out: string[] = [];
  let inList = false;
  let inTable = false;
  const inline = (s: string) =>
    escapeHtml(s)
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/`(.+?)`/g, "<code>$1</code>");
  for (const raw of markdown.split("\n")) {
    const line = raw.trimEnd();
    if (line.startsWith("|")) {
      const cells = line.split("|").slice(1, -1).map((c) => c.trim());
      if (cells.every((c) => /^-+$/.test(c))) continue;
      if (!inTable) { out.push("<table>"); inTable = true; }
      out.push("<tr>" + cells.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>");
      continue;
    }
    if (inTable) { out.push("</table>"); inTable = false; }
    const item = line.match(/^\s*(\d+\.|-)\s+(.*)/);
    if (item) {
      if (!inList) { out.push("<ul>"); inList = true; }
      out.push(`<li>${inline(item[2])}</li>`);
      continue;
    }
    if (inList) { out.push("</ul>"); inList = false; }
    const heading = line.match(/^(#{1,3})\s+(.*)/);
    if (heading) out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
    else if (line) out.push(`<p>${inline(line)}</p>`);
  }
  if (inList) out.push("</ul>");
  if (inTable) out.push("</table>");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Briefing · Job leads</title><link rel="stylesheet" href="/styles.css"></head><body><main class="shell briefing"><p><a href="/">← Back to leads</a></p>${out.join("\n")}</main></body></html>`;
}


const FINDER_SEARCHES_PER_MINUTE = 8;

async function withinFinderLimit(request: Request, db: D1Database): Promise<boolean> {
  const time = Math.floor(Date.now() / 1000);
  const cutoff = time - 60;
  const row = await db
    .prepare(
      `INSERT INTO write_limits (client, writes, window_start) VALUES (?1, 1, ?2)
       ON CONFLICT (client) DO UPDATE SET
         writes = CASE WHEN window_start > ?3 THEN writes + 1 ELSE 1 END,
         window_start = CASE WHEN window_start > ?3 THEN window_start ELSE ?2 END
       RETURNING writes`,
    )
    .bind(`finder:${clientId(request)}`, time, cutoff)
    .first<{ writes: number }>();
  return (row?.writes ?? 1) <= FINDER_SEARCHES_PER_MINUTE;
}

async function finderSearch(request: Request, env: AppEnv): Promise<Response> {
  if (!(await withinFinderLimit(request, env.DB))) return json({ error: "Too many searches. Wait a minute and try again." }, 429);
  const raw = await readBody(request);
  if (raw === null) return json({ error: "Request too large" }, 413);
  let body: { query?: string; category?: string; profile?: string };
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const query = String(body.query || "").slice(0, 120);
  const category = String(body.category || "Any").slice(0, 40);
  const profile = String(body.profile || "").slice(0, 1500);
  const result = await searchJobs(query, category, env);
  const ai = await rankJobs(result.jobs, profile, env.AI);
  return json({ ...result, links: deepLinks([query, category].filter(Boolean).join(" ")), ai });
}

async function finderSave(request: Request, db: D1Database): Promise<Response> {
  if (!(await withinWriteLimit(request, db))) return json({ error: "Too many saves. Wait a minute and try again." }, 429);
  const raw = await readBody(request);
  if (raw === null) return json({ error: "Request too large" }, 413);
  let body: { job?: Partial<FinderJob> };
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  const job = body.job;
  if (!job || typeof job.id !== "string" || typeof job.title !== "string" || !safeUrl(String(job.url || ""))) {
    return json({ error: "A job with a title and link is required" }, 400);
  }
  const snapshot = cleanLead({
    id: job.id.slice(0, 600),
    source: "finder",
    title: job.title,
    company: job.company || "",
    url: job.url,
    location: job.location || "",
    employment_type: job.contract || "",
    salary: job.salary || "",
    schedule: job.workplace || "",
    bucket: "review",
    score: 0,
    summary: stripHtml(job.description || "", 600),
    attribution: job.source || "Finder",
    collected_at: new Date().toISOString(),
    posted_at: job.postedAt || null,
    category: "other",
    contract_type: "unknown",
    eligibility: "unknown",
    schedule_kind: "unknown",
    pay_currency: job.currency || "",
    pay_hourly_usd: null,
    pay_monthly_usd: job.salaryMin ?? null,
    hire_speed: 0,
  });
  await db
    .prepare(
      `INSERT INTO lead_status (lead_id, status, notes, snapshot) VALUES (?1, 'Saved', '', ?2)
       ON CONFLICT (lead_id) DO UPDATE SET status = 'Saved', snapshot = excluded.snapshot,
         updated_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now')`,
    )
    .bind(snapshot.id, JSON.stringify(snapshot))
    .run();
  return json({ ok: true });
}


async function withinAiLimit(request: Request, env: AppEnv): Promise<boolean> {
  if (!env.CACHE) return true;
  const key = `ai:${clientId(request)}:${new Date().toISOString().slice(0, 13)}`;
  const current = Number((await env.CACHE.get(key)) || "0");
  if (current >= 20) return false;
  await env.CACHE.put(key, String(current + 1), { expirationTtl: 3600 });
  return true;
}

async function assistantReply(request: Request, env: AppEnv, kind: string): Promise<Response> {
  if (!(await withinAiLimit(request, env))) return json({ error: "Too many AI requests. Try again later." }, 429);
  const raw = await readBody(request);
  if (raw === null) return json({ error: "Request too large" }, 413);
  let body: { profile?: { cvText?: string; roles?: string }; job?: { title?: string; description?: string }; answer?: string };
  try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
  const title = String(body.job?.title || "this role").slice(0, 180);
  const profile = `${body.profile?.roles || ""} ${body.profile?.cvText || ""}`.slice(0, 4000);
  const fallback = keywordKit(title, profile);
  if (kind === "kit") {
    const ai = await askAi(env.AI, `Write a short cover note, two CV bullet tweaks, and two screening answers for ${title}. Profile: ${profile}. Posting: ${String(body.job?.description || "").slice(0, 1500)}`);
    return json({ cover: ai || fallback.cover, bullets: fallback.bullets.join(" "), answers: fallback.answers.join(" ") });
  }
  if (kind === "prep") {
    const ai = await askAi(env.AI, `For ${title}, list tools to brush up on, likely interview questions, which projects to show, and one thing to practice. Profile: ${profile}`);
    return json({ prepare: ai || fallback.prepare });
  }
  const ai = await askAi(env.AI, `Give brief interview feedback on this answer for ${title}: ${String(body.answer || "").slice(0, 1500)}`);
  return json({ feedback: ai || "Name the task, the tool you used, and the result. Keep the answer under one minute." });
}

async function subscribeAlert(request: Request, env: AppEnv): Promise<Response> {
  if (!(await withinWriteLimit(request, env.DB))) return json({ error: "Too many signups. Wait a minute and try again." }, 429);
  const raw = await readBody(request);
  if (raw === null) return json({ error: "Request too large" }, 413);
  let body: { email?: string; frequency?: string; timezone?: string; query?: string; category?: string };
  try { body = JSON.parse(raw); } catch { return json({ error: "Invalid JSON" }, 400); }
  const email = cleanEmail(String(body.email || ""));
  const frequency = ["Daily", "Weekly", "Monthly"].includes(String(body.frequency)) ? String(body.frequency) : "";
  if (!email || !frequency) return json({ error: "Enter a valid email and frequency." }, 400);
  const secret = env.ALERT_TOKEN_SECRET || "";
  if (!secret) return json({ error: "Alerts are not configured yet." }, 503);
  const id = crypto.randomUUID();
  const token = await hashToken(secret, id, "manage");
  await env.DB.prepare("INSERT INTO job_alerts (id, email, search, frequency, timezone, confirmed, token_hash) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6)")
    .bind(id, email, JSON.stringify({ query: String(body.query || "").slice(0, 120), category: String(body.category || "Any").slice(0, 40) }), frequency, String(body.timezone || "Asia/Manila").slice(0, 60), token)
    .run();
  const links = confirmLinks(id, token);
  const sent = await sendAlertEmail(env, email, "Confirm your job alerts", `<p>Confirm this saved search.</p><p><a href="${links.confirm}">Confirm subscription</a></p><p><a href="${links.unsubscribe}">Unsubscribe</a></p>`, `Confirm: ${links.confirm}`);
  if (!alertsReady(env)) return json({ message: "Subscription saved. Alerts start soon, after the email key is added. Check your inbox if a confirmation was sent." });
  return json({ message: sent ? "Check your email to confirm the subscription." : "Subscription saved, but the confirmation email could not be sent." });
}

async function alertAction(url: URL, env: AppEnv, action: string): Promise<Response> {
  const id = url.searchParams.get("id") || "";
  const token = url.searchParams.get("token") || "";
  const secret = env.ALERT_TOKEN_SECRET || "";
  if (!id || !secret || token !== await hashToken(secret, id, "manage")) return html("<p>That link is not valid.</p>", 400);
  if (action === "confirm") {
    await env.DB.prepare("UPDATE job_alerts SET confirmed = 1 WHERE id = ?1").bind(id).run();
    return html("<p>Subscription confirmed. You can close this page.</p>");
  }
  if (action === "unsubscribe") {
    await env.DB.prepare("DELETE FROM job_alerts WHERE id = ?1").bind(id).run();
    return html("<p>You are unsubscribed.</p>");
  }
  if (url.searchParams.get("frequency")) {
    const frequency = url.searchParams.get("frequency") || "";
    if (["Daily", "Weekly", "Monthly"].includes(frequency)) {
      await env.DB.prepare("UPDATE job_alerts SET frequency = ?1 WHERE id = ?2").bind(frequency, id).run();
      return html(`<p>Frequency updated to ${frequency}.</p>`);
    }
  }
  return html(`<p>Choose a frequency:</p><p><a href="?id=${id}&token=${token}&frequency=Daily">Daily</a> · <a href="?id=${id}&token=${token}&frequency=Weekly">Weekly</a> · <a href="?id=${id}&token=${token}&frequency=Monthly">Monthly</a></p><p><a href="/alerts/unsubscribe?id=${id}&token=${token}">Unsubscribe</a></p>`);
}

async function handle(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method === "GET" && path === "/robots.txt") return respond("User-agent: *\nDisallow: /\n", "text/plain");
  if (method === "GET" && path === "/styles.css") return respond(styles, "text/css");
  if (method === "GET" && path === "/favicon.ico") return respond(null, "text/plain", 204);

  const authEnabled = env.AUTH_ENABLED === "true";
  const password = env.DASHBOARD_PASSWORD ?? "";

  if (method !== "GET" && method !== "POST") return respond("Method not allowed", "text/plain", 405);
  if (method === "POST" && !sameOrigin(request, url)) return json({ error: "Cross-site request refused" }, 403);

  if (!authEnabled && (path === "/login" || path === "/logout")) return redirect("/");
  if (authEnabled && method === "POST" && path === "/login") {
    const raw = await readBody(request);
    if (raw === null) return loginPage("That request was too large.", 413);
    const result = await login(request, env.DB, new URLSearchParams(raw).get("password") ?? "", password);
    if (result.ok) return redirect("/", result.cookie);
    console.log(JSON.stringify({ message: "sign-in refused", reason: result.reason }));
    return result.reason === "locked"
      ? loginPage("Too many attempts. Wait 15 minutes and try again.", 429)
      : loginPage("That password is not correct.", 401);
  }

  if (authEnabled && method === "POST" && path === "/logout") {
    return redirect("/", await logout(request, env.DB, password));
  }

  // The postings stay public even when sign-in is on. Sign-in only unlocks editing.
  if (authEnabled && method === "GET" && path === "/login-page") return loginPage();

  if (method === "GET" && path === "/") return html(dashboardHtml);
  if (method === "GET" && path === "/app.js") return respond(appJs, "text/javascript");
  if (method === "GET" && path === "/finder") return html(finderHtml);
  if (method === "GET" && path === "/finder.js") return respond(finderJs, "text/javascript");
  if (method === "GET" && path === "/briefing") return html(briefingPage(briefingMd));
  if (method === "GET" && path === "/api/session") {
    // Editing needs sign-in, so the public page stays read-only while sign-in is off.
    const signedIn = authEnabled && (await isSignedIn(request, env.DB, password));
    return json({ authEnabled, canEdit: signedIn, signedIn });
  }
  if (method === "GET" && path === "/api/leads") return leadsResponse(env.DB);
  if (method === "POST" && path === "/api/finder/search") return finderSearch(request, env);
  if (method === "POST" && path === "/api/finder/save") return finderSave(request, env.DB);
  if (method === "POST" && path === "/api/assistant/kit") return assistantReply(request, env, "kit");
  if (method === "POST" && path === "/api/assistant/prep") return assistantReply(request, env, "prep");
  if (method === "POST" && path === "/api/assistant/interview") return assistantReply(request, env, "interview");
  if (method === "POST" && path === "/api/alerts/subscribe") return subscribeAlert(request, env);
  if (method === "GET" && path === "/alerts/confirm") return alertAction(url, env, "confirm");
  if (method === "GET" && path === "/alerts/unsubscribe") return alertAction(url, env, "unsubscribe");
  if (method === "GET" && path === "/alerts/manage") return alertAction(url, env, "manage");
  if (method === "GET" && path === "/api/status") {
    const includeNotes = authEnabled && (await isSignedIn(request, env.DB, password));
    return listSaved(env.DB, includeNotes);
  }
  if (method === "POST" && path === "/api/status") {
    // With sign-in on, only the signed-in owner can change status or notes.
    if (authEnabled && password.length < MIN_PASSWORD_LENGTH) return lockedPage();
    if (!authEnabled || !(await isSignedIn(request, env.DB, password))) {
      return json({ error: "Sign in required" }, 401);
    }
    if (!(await withinWriteLimit(request, env.DB))) {
      return json({ error: "Too many saves. Wait a minute and try again." }, 429);
    }
    return saveLead(request, env.DB);
  }
  return json({ error: "Not found" }, 404);
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "request failed",
          path: new URL(request.url).pathname,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  },
} satisfies ExportedHandler<AppEnv>;
