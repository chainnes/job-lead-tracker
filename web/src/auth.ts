// Owner-only sign-in. The password lives only in the DASHBOARD_PASSWORD secret.

export const MIN_PASSWORD_LENGTH = 12;
const SESSION_SECONDS = 14 * 24 * 60 * 60;
const WINDOW_SECONDS = 15 * 60;
export const MAX_FAILURES = 8;
const MAX_GLOBAL_FAILURES = 200;

const encoder = new TextEncoder();

function toHex(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", encoder.encode(value));
}

export async function passwordMatches(provided: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(provided), sha256(expected)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Session IDs are stored as an HMAC keyed by the password, so changing it signs everyone out. */
async function sessionKey(token: string, password: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(`session:${token}`)));
}

function isLocal(url: URL): boolean {
  return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

function cookieName(url: URL): string {
  return isLocal(url) ? "jlt_session" : "__Host-jlt_session";
}

function cookie(url: URL, value: string, maxAge: number): string {
  const secure = isLocal(url) ? "" : "; Secure";
  return `${cookieName(url)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function readToken(request: Request, url: URL): string | null {
  const name = `${cookieName(url)}=`;
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(name)) {
      const token = trimmed.slice(name.length);
      return /^[0-9a-f]{64}$/.test(token) ? token : null;
    }
  }
  return null;
}

const now = () => Math.floor(Date.now() / 1000);

export async function isSignedIn(request: Request, db: D1Database, password: string): Promise<boolean> {
  const token = readToken(request, new URL(request.url));
  if (!token) return false;
  const row = await db
    .prepare("SELECT 1 AS ok FROM sessions WHERE token_hash = ?1 AND expires_at > ?2")
    .bind(await sessionKey(token, password), now())
    .first();
  return row !== null;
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

export type LoginResult =
  | { ok: true; cookie: string }
  | { ok: false; reason: "wrong" | "locked" };

export async function login(
  request: Request,
  db: D1Database,
  provided: string,
  password: string,
): Promise<LoginResult> {
  const time = now();
  const client = toHex(await sha256(`client:${clientId(request)}`));
  const cutoff = time - WINDOW_SECONDS;

  const { results } = await db
    .prepare("SELECT client, failures FROM login_attempts WHERE client IN (?1, 'global') AND window_start > ?2")
    .bind(client, cutoff)
    .all<{ client: string; failures: number }>();
  for (const row of results) {
    const limit = row.client === "global" ? MAX_GLOBAL_FAILURES : MAX_FAILURES;
    if (row.failures >= limit) return { ok: false, reason: "locked" };
  }

  if (!(await passwordMatches(provided, password))) {
    const record = `INSERT INTO login_attempts (client, failures, window_start) VALUES (?1, 1, ?2)
      ON CONFLICT (client) DO UPDATE SET
        failures = CASE WHEN window_start > ?3 THEN failures + 1 ELSE 1 END,
        window_start = CASE WHEN window_start > ?3 THEN window_start ELSE ?2 END`;
    await db.batch([
      db.prepare(record).bind(client, time, cutoff),
      db.prepare(record).bind("global", time, cutoff),
    ]);
    return { ok: false, reason: "wrong" };
  }

  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  await db.batch([
    db.prepare("DELETE FROM login_attempts WHERE client = ?1 OR window_start <= ?2").bind(client, cutoff),
    db.prepare("DELETE FROM sessions WHERE expires_at <= ?1").bind(time),
    db
      .prepare("INSERT INTO sessions (token_hash, expires_at) VALUES (?1, ?2)")
      .bind(await sessionKey(token, password), time + SESSION_SECONDS),
  ]);
  return { ok: true, cookie: cookie(new URL(request.url), token, SESSION_SECONDS) };
}

export async function logout(request: Request, db: D1Database, password: string): Promise<string> {
  const url = new URL(request.url);
  const token = readToken(request, url);
  if (token) {
    await db
      .prepare("DELETE FROM sessions WHERE token_hash = ?1")
      .bind(await sessionKey(token, password))
      .run();
  }
  return cookie(url, "", 0);
}
