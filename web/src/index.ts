import appJs from "../generated/app.txt";
import leadsJson from "../generated/leads.txt";
import styles from "../generated/styles.txt";
import dashboardHtml from "./pages/dashboard.html";
import loginHtml from "./pages/login.html";
import { cleanLead, isLeadStatus, MAX_NOTES, type Lead } from "../shared/leads";
import { isSignedIn, login, logout, MIN_PASSWORD_LENGTH } from "./auth";

interface AppEnv extends Env {
  DASHBOARD_PASSWORD?: string;
}

const MAX_BODY_BYTES = 32 * 1024;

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

async function listSaved(db: D1Database): Promise<Response> {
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
    return { ...row, snapshot };
  });
  return json({ saved });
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
  if (!isLeadStatus(status)) return json({ error: "Unknown status" }, 400);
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

async function handle(request: Request, env: AppEnv): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method;

  if (method === "GET" && path === "/robots.txt") return respond("User-agent: *\nDisallow: /\n", "text/plain");
  if (method === "GET" && path === "/styles.css") return respond(styles, "text/css");
  if (method === "GET" && path === "/favicon.ico") return respond(null, "text/plain", 204);

  const password = env.DASHBOARD_PASSWORD ?? "";
  if (password.length < MIN_PASSWORD_LENGTH) return lockedPage();

  if (method !== "GET" && method !== "POST") return respond("Method not allowed", "text/plain", 405);
  if (method === "POST" && !sameOrigin(request, url)) return json({ error: "Cross-site request refused" }, 403);

  if (method === "POST" && path === "/login") {
    const raw = await readBody(request);
    if (raw === null) return loginPage("That request was too large.", 413);
    const result = await login(request, env.DB, new URLSearchParams(raw).get("password") ?? "", password);
    if (result.ok) return redirect("/", result.cookie);
    console.log(JSON.stringify({ message: "sign-in refused", reason: result.reason }));
    return result.reason === "locked"
      ? loginPage("Too many attempts. Wait 15 minutes and try again.", 429)
      : loginPage("That password is not correct.", 401);
  }

  if (method === "POST" && path === "/logout") return redirect("/", await logout(request, env.DB, password));

  if (!(await isSignedIn(request, env.DB, password))) {
    if (method === "GET" && path === "/") return loginPage();
    return json({ error: "Sign in required" }, 401);
  }

  if (method === "GET" && path === "/") return html(dashboardHtml);
  if (method === "GET" && path === "/app.js") return respond(appJs, "text/javascript");
  if (method === "GET" && path === "/api/leads") return respond(leadsJson, "application/json");
  if (method === "GET" && path === "/api/status") return listSaved(env.DB);
  if (method === "POST" && path === "/api/status") return saveLead(request, env.DB);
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
