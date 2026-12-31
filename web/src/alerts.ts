const SITE = "https://job-lead-tracker.pages.dev";

export type AlertEnv = {
  DB: D1Database;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  ALERT_TOKEN_SECRET?: string;
};

export function alertsReady(env: AlertEnv): boolean {
  return Boolean(env.RESEND_API_KEY);
}

async function sign(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hashToken(secret: string, id: string, purpose: string): Promise<string> {
  return sign(secret, `${purpose}:${id}`);
}

export async function sendAlertEmail(env: AlertEnv, to: string, subject: string, html: string, text: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.log(JSON.stringify({ message: "alert email skipped", reason: "RESEND_API_KEY is not set" }));
    return false;
  }
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify({
      from: env.RESEND_FROM || "Job Alerts <onboarding@resend.dev>",
      to: [to],
      subject,
      html,
      text,
    }),
  });
  if (!response.ok) {
    console.log(JSON.stringify({ message: "alert email failed", status: response.status }));
    return false;
  }
  return true;
}

export function confirmLinks(id: string, token: string): { confirm: string; unsubscribe: string; manage: string } {
  return {
    confirm: `${SITE}/alerts/confirm?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`,
    unsubscribe: `${SITE}/alerts/unsubscribe?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`,
    manage: `${SITE}/alerts/manage?id=${encodeURIComponent(id)}&token=${encodeURIComponent(token)}`,
  };
}

export function cleanEmail(value: string): string {
  const email = value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 120 ? email : "";
}
