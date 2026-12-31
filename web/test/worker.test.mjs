import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestHarness } from "wrangler";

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
            { binding: "DB", database_name: "test", database_id: "00000000-0000-0000-0000-000000000001", migrations_dir: "migrations" },
          ],
          vars,
        },
      },
    ],
  });
}

describe("public dashboard with sign-in off", () => {
  const server = harness({ AUTH_ENABLED: "false", DASHBOARD_PASSWORD: "" });
  const get = (path) => server.fetch(origin + path);
  const save = (data, headers = {}) =>
    server.fetch(origin + "/api/status", {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "secret", ...data }),
    });

  before(() => server.listen());
  beforeEach(async () => {
    await server.reset();
    await server.getWorker().applyD1Migrations("DB");
  });
  after(() => server.close());

  test("pages and data open without signing in", async () => {
    assert.match(await (await get("/")).text(), /Job leads/);
    assert.match(await (await get("/briefing")).text(), /Fit score/);
    assert.match(await (await get("/finder")).text(), /Generate jobs/);
    for (const path of ["/api/leads", "/api/status", "/api/session", "/app.js", "/finder.js"]) {
      assert.equal((await get(path)).status, 200, path);
    }
    const leads = await (await get("/api/leads")).json();
    assert.equal(leads.defaults.contract, "contract,part_time,freelance");
    assert.ok(Array.isArray(leads.leads));
  });

  test("editing is refused while sign-in is off, so the page stays read-only", async () => {
    assert.equal((await save({})).status, 401);
    const session = await (await get("/api/session")).json();
    assert.equal(session.canEdit, false);
  });

  test("cross-site posts are still refused", async () => {
    const response = await server.fetch(origin + "/api/status", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: "{}",
    });
    assert.equal(response.status, 403);
  });
});
