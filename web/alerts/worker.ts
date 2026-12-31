interface AlertWorkerEnv {
  DB: D1Database;
  RESEND_API_KEY?: string;
  RESEND_FROM?: string;
  ALERT_TOKEN_SECRET?: string;
}

const SITE = "https://job-lead-tracker.pages.dev";

function due(frequency: string, lastSent: string | null, now: Date): boolean {
  if (!lastSent) return true;
  const age = now.getTime() - new Date(lastSent).getTime();
  if (frequency === "Weekly") return age >= 7 * 86400000;
  if (frequency === "Monthly") return age >= 28 * 86400000;
  return age >= 20 * 3600000;
}

async function search(query: string, category: string): Promise<{ title: string; company: string; url: string; source: string }[]> {
  const response = await fetch(`${SITE}/api/finder/search`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: SITE },
    body: JSON.stringify({ query, category, profile: "" }),
  });
  if (!response.ok) return [];
  const data = (await response.json()) as { jobs?: { title: string; company: string; url: string; source: string }[] };
  return (data.jobs || []).slice(0, 12);
}

async function send(env: AlertWorkerEnv, to: string, subject: string, html: string, text: string): Promise<void> {
  if (!env.RESEND_API_KEY) {
    console.log(JSON.stringify({ message: "alert digest skipped", reason: "RESEND_API_KEY is not set" }));
    return;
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
  if (!response.ok) console.log(JSON.stringify({ message: "alert digest failed", status: response.status }));
}

async function token(secret: string, id: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`manage:${id}`));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export default {
  async scheduled(_controller: ScheduledController, env: AlertWorkerEnv): Promise<void> {
    if (!env.RESEND_API_KEY) {
      console.log(JSON.stringify({ message: "RESEND_API_KEY is missing. Subscriptions stay saved and alerts will start when the key is added." }));
      return;
    }
    const secret = env.ALERT_TOKEN_SECRET || "";
    const { results } = await env.DB.prepare("SELECT id, email, search, frequency, last_sent FROM job_alerts WHERE confirmed = 1").all<{
      id: string;
      email: string;
      search: string;
      frequency: string;
      last_sent: string | null;
    }>();
    const now = new Date();
    for (const row of results.slice(0, 20)) {
      if (!due(row.frequency, row.last_sent, now)) continue;
      const saved = JSON.parse(row.search) as { query?: string; category?: string };
      const jobs = await search(saved.query || "", saved.category || "Any");
      const manage = `${SITE}/alerts/manage?id=${encodeURIComponent(row.id)}&token=${encodeURIComponent(await token(secret, row.id))}`;
      const unsubscribe = `${SITE}/alerts/unsubscribe?id=${encodeURIComponent(row.id)}&token=${encodeURIComponent(await token(secret, row.id))}`;
      const lines = jobs.map((job) => `${job.title} at ${job.company} (${job.source}): ${job.url}`);
      const html = `<p>New matches for ${saved.query || "your search"}.</p><table border="1" cellpadding="6"><tr><th>Title</th><th>Company</th><th>Source</th><th>Apply</th></tr>${jobs
        .map((job) => `<tr><td>${job.title}</td><td>${job.company}</td><td>${job.source}</td><td><a href="${job.url}">Apply</a></td></tr>`)
        .join("")}</table><p><a href="${SITE}/finder">Open the job assistant</a> to download Excel or CSV.</p><p><a href="${manage}">Manage frequency</a> · <a href="${unsubscribe}">Unsubscribe</a></p>`;
      await send(env, row.email, `Job alert: ${saved.query || "saved search"}`, html, `${lines.join("\n")}\n\nManage: ${manage}\nUnsubscribe: ${unsubscribe}`);
      await env.DB.prepare("UPDATE job_alerts SET last_sent = ?1 WHERE id = ?2").bind(now.toISOString(), row.id).run();
    }
  },
};
