// Gets Cloudflare ready for `wrangler pages deploy`:
// 1. finds or creates the D1 database and applies migrations,
// 2. finds or creates the Pages project and binds the database to it,
// 3. stages the build in .deploy/ and reports the real pages.dev address.
import { spawnSync } from "node:child_process";
import { appendFile, cp, mkdir, rm, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export const PROJECT = "job-lead-tracker";
export const DATABASE = "job-lead-tracker";
const API = "https://api.cloudflare.com/client/v4";

export function makeClient({ token, account, fetchImpl = fetch }) {
  return async function call(method, path, body, { allowMissing = false } = {}) {
    const response = await fetchImpl(`${API}/accounts/${account}${path}`, {
      method,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (response.ok && data.success !== false) return data.result;
    const errors = data.errors ?? [];
    if (allowMissing && (response.status === 404 || errors.some((e) => e.code === 8000007))) return null;
    const detail = errors.map((e) => `${e.code}: ${e.message}`).join("; ") || response.statusText;
    const hint =
      response.status === 401 || response.status === 403
        ? " Check that CLOUDFLARE_API_TOKEN has Account > Cloudflare Pages > Edit and Account > D1 > Edit."
        : "";
    throw new Error(`Cloudflare API ${method} ${path} failed (${response.status}): ${detail}.${hint}`);
  };
}

export async function ensureDatabase(call) {
  const found = await call("GET", `/d1/database?name=${DATABASE}`);
  const existing = found.find((db) => db.name === DATABASE);
  if (existing) return existing.uuid;
  console.log(`Creating D1 database ${DATABASE}`);
  const created = await call("POST", "/d1/database", { name: DATABASE, primary_location_hint: "apac" });
  return created.uuid;
}

export async function ensureKv(call) {
  const listed = await call("GET", "/storage/kv/namespaces?per_page=100");
  const existing = (listed || []).find((item) => item.title === "job-lead-tracker-cache");
  if (existing) return existing.id;
  console.log("Creating KV namespace job-lead-tracker-cache");
  const created = await call("POST", "/storage/kv/namespaces", { title: "job-lead-tracker-cache" });
  return created.id;
}

export async function ensureProject(call, databaseId, kvId) {
  const path = `/pages/projects/${PROJECT}`;
  let project = await call("GET", path, undefined, { allowMissing: true });
  if (!project) {
    console.log(`Creating Pages project ${PROJECT}`);
    project = await call("POST", "/pages/projects", { name: PROJECT, production_branch: "main" });
  }
  const production = project.deployment_configs?.production ?? {};
  const needsDb = production.d1_databases?.DB?.id !== databaseId;
  const needsKv = kvId && production.kv_namespaces?.CACHE?.namespace_id !== kvId;
  const needsAi = !production.ai_bindings?.AI;
  if (needsDb || needsKv || needsAi) {
    console.log("Updating Pages bindings");
    // Only bindings change. Existing secrets stay in place.
    const productionUpdate = { fail_open: false };
    if (needsDb) productionUpdate.d1_databases = { DB: { id: databaseId } };
    if (needsKv) productionUpdate.kv_namespaces = { CACHE: { namespace_id: kvId } };
    if (needsAi) productionUpdate.ai_bindings = { AI: {} };
    // Cloudflare requires fail_open to match in production and preview.
    await call("PATCH", path, {
      deployment_configs: {
        production: productionUpdate,
        preview: { ...productionUpdate },
      },
    });
  }
  return {
    url: `https://${project.subdomain}`,
    branch: project.production_branch || "main",
    authEnabled: production.env_vars?.AUTH_ENABLED?.value === "true",
    hasPassword: Boolean(production.env_vars?.DASHBOARD_PASSWORD),
  };
}

async function ensureAlertSecret(call) {
  if (process.env.ALERT_TOKEN_SECRET) return process.env.ALERT_TOKEN_SECRET;
  const project = await call("GET", `/pages/projects/${PROJECT}`);
  if (project.deployment_configs?.production?.env_vars?.ALERT_TOKEN_SECRET) {
    console.log("ALERT_TOKEN_SECRET is already set on Pages. Add the same value as a GitHub secret so the alert Worker can sign links.");
    return "";
  }
  const generated = [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const put = spawnSync("wrangler", ["pages", "secret", "put", "ALERT_TOKEN_SECRET", "--project-name", PROJECT], {
    input: generated,
    stdio: ["pipe", "inherit", "inherit"],
    env: { ...process.env, CI: "true" },
  });
  if (put.status !== 0) console.warn("Could not set ALERT_TOKEN_SECRET on Pages.");
  console.log("Created ALERT_TOKEN_SECRET for this deploy. Save the same value as GitHub secret ALERT_TOKEN_SECRET so later deploys keep working links.");
  return generated;
}

async function deployAlerts(databaseId, alertSecret) {
  const config = {
    name: "job-lead-alerts",
    main: "worker.js",
    compatibility_date: "2026-12-29",
    workers_dev: false,
    triggers: { crons: ["0 0 * * *"] },
    d1_databases: [{ binding: "DB", database_name: "job-lead-tracker", database_id: databaseId }],
  };
  await writeFile(".deploy/alerts.json", JSON.stringify(config, null, 2));
  const deployed = spawnSync("wrangler", ["deploy", "--config", ".deploy/alerts.json"], {
    cwd: "dist-alerts",
    stdio: "inherit",
    env: { ...process.env, CI: "true" },
  });
  // wrangler resolves main relative to the config file, so deploy from .deploy.
  if (deployed.status !== 0) {
    const retry = spawnSync("wrangler", ["deploy", "../dist-alerts/worker.js", "--config", "alerts.json", "--name", "job-lead-alerts"], {
      cwd: ".deploy",
      stdio: "inherit",
      env: { ...process.env, CI: "true" },
    });
    if (retry.status !== 0) console.warn("Alert Worker deploy failed. Pages search still works. The API token needs Workers Scripts Edit.");
  }
  for (const name of ["RESEND_API_KEY", "RESEND_FROM", "ALERT_TOKEN_SECRET"]) {
    const value = name === "ALERT_TOKEN_SECRET" ? alertSecret || process.env[name] : process.env[name];
    if (!value) {
      console.log(`${name} is not set for alert sending.`);
      continue;
    }
    if (name !== "ALERT_TOKEN_SECRET" || !process.env.PAGES_SECRET_ALREADY) {
      spawnSync("wrangler", ["pages", "secret", "put", name, "--project-name", "job-lead-tracker"], {
        input: value,
        stdio: ["pipe", "inherit", "inherit"],
        env: { ...process.env, CI: "true" },
      });
    }
    spawnSync("wrangler", ["secret", "put", name, "--name", "job-lead-alerts"], {
      input: value,
      stdio: ["pipe", "inherit", "inherit"],
      env: { ...process.env, CI: "true" },
    });
  }
}

async function main() {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const account = process.env.CLOUDFLARE_ACCOUNT_ID;
  if (!token || !account) throw new Error("CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID must be set.");
  const call = makeClient({ token, account });

  const databaseId = await ensureDatabase(call);
  await rm(".deploy", { recursive: true, force: true });
  await mkdir(".deploy");
  await writeFile(
    ".deploy/d1.json",
    JSON.stringify({
      send_metrics: false,
      d1_databases: [
        { binding: "DB", database_name: DATABASE, database_id: databaseId, migrations_dir: "../migrations" },
      ],
    }),
  );
  const migrated = spawnSync(
    "wrangler",
    ["d1", "migrations", "apply", "DB", "--remote", "--config", ".deploy/d1.json"],
    { stdio: "inherit", env: { ...process.env, CI: "true" } },
  );
  if (migrated.status !== 0) throw new Error("Applying D1 migrations failed.");
  const sync = spawnSync("node", ["scripts/sync-leads.mjs"], { stdio: "inherit" });
  if (sync.status !== 0) console.warn("Could not sync leads to D1; the site will use the bundled copy.");

  let kvId = null;
  try {
    kvId = await ensureKv(call);
  } catch (error) {
    console.warn(`KV cache was not created: ${error.message}. Add Account > Workers KV Storage > Edit to the API token.`);
  }
  const project = await ensureProject(call, databaseId, kvId);
  const alertSecret = await ensureAlertSecret(call);
  if (alertSecret) process.env.ALERT_TOKEN_SECRET = alertSecret;
  await deployAlerts(databaseId, alertSecret);
  await cp("dist", ".deploy/dist", { recursive: true });

  const lines = [`Dashboard URL: ${project.url}`];
  if (project.authEnabled && !project.hasPassword) {
    lines.push(
      "Sign-in is enabled but DASHBOARD_PASSWORD is not set on the Pages project, so status and notes cannot be edited. " +
        "The public lead list still opens. Add the password as an encrypted secret in Cloudflare, then run this workflow again.",
    );
  }
  for (const line of lines) console.log(line);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `branch=${project.branch}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `## Job leads dashboard\n\n${lines.join("\n\n")}\n`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
