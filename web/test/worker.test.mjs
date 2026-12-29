import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestHarness } from "wrangler";

// Runs the built dist/_worker.js in the local Workers runtime with a local D1.
const PASSWORD = randomBytes(12).toString("hex");
const origin = "https://job-lead-tracker.pages.dev";

function harness(vars) {
  return createTestHarness({
    workers: [
      {
        config: {
          name: "job-lead-tracker-test",
          main: "dist/_worker.js",
          compatibility_date: "2026-12-29",
          d1_databases: [
            {
              binding: "DB",
              database_name: "test",
              database_id: "00000000-0000-0000-0000-000000000001",
              migrations_dir: "migrations",
            },
          ],
          secrets: vars,
        },
      },
    ],
  });
}

function helpers(server) {
  const post = (path, { body, headers = {}, cookie } = {}) =>
    server.fetch(origin + path, {
      method: "POST",
      redirect: "manual",
      body,
      headers: { origin, ...(cookie ? { cookie } : {}), ...headers },
    });
  const get = (path, cookie) => server.fetch(origin + path, { headers: cookie ? { cookie } : {} });
  const save = (data, cookie) =>
    post("/api/status", {
      cookie,
      body: JSON.stringify({ leadId: "test:1", lead: { id: "test:1", title: "AI Engineer" }, notes: "", ...data }),
    });
  return { post, get, save };
}

describe("with sign-in off (default)", () => {
  const server = harness({ AUTH_ENABLED: "false", DASHBOARD_PASSWORD: "" });
  const { post, get, save } = helpers(server);
  before(async () => {
    await server.listen();
  });
  beforeEach(async () => {
    await server.reset();
    await server.getWorker().applyD1Migrations("DB");
  });
  after(() => server.close());

  test("the dashboard opens without signing in", async () => {
    const page = await get("/");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Collected leads/);
    assert.equal(page.headers.get("cache-control"), "private, no-store");
    for (const path of ["/api/leads", "/api/status", "/app.js"]) {
      assert.equal((await get(path)).status, 200, path);
    }
  });

  test("sign-in routes just return to the dashboard", async () => {
    for (const path of ["/login", "/logout"]) {
      const response = await post(path, { body: "password=x" });
      assert.equal(response.status, 303, path);
      assert.equal(response.headers.get("location"), "/");
    }
  });

  test("status and notes are saved and validated", async () => {
    assert.equal((await save({ status: "Bogus" })).status, 400);
    assert.equal((await save({ status: "Applied", notes: "Sent CV" })).status, 200);
    const { saved } = await (await get("/api/status")).json();
    assert.equal(saved[0].status, "Applied");
    assert.equal(saved[0].notes, "Sent CV");
    await save({ status: "New" });
    assert.equal((await (await get("/api/status")).json()).saved.length, 0);
  });

  test("cross-site saves are refused", async () => {
    assert.equal((await save({ status: "Applied" }, undefined)).status, 200);
    const response = await post("/api/status", {
      body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "" }),
      headers: { origin: "https://evil.example" },
    });
    assert.equal(response.status, 403);
  });

  test("saves are rate limited per client", async () => {
    const ip = { "cf-connecting-ip": "203.0.113.7" };
    for (let i = 0; i < 60; i++) assert.equal((await save({ status: "Applied" }, undefined)).status, 200);
    const blocked = await post("/api/status", {
      body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "" }),
      headers: ip,
    });
    // The earlier saves came from no IP ("local"); this client is separate.
    assert.equal(blocked.status, 200);
    for (let i = 0; i < 59; i++) {
      await post("/api/status", {
        body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "" }),
        headers: ip,
      });
    }
    const over = await post("/api/status", {
      body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "" }),
      headers: ip,
    });
    assert.equal(over.status, 429);
  });
});

