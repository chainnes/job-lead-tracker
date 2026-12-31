import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestHarness } from "wrangler";

// Runs the built dist/_worker.js in the local Workers runtime with a local D1.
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
          vars,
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

const PASSWORD = randomBytes(12).toString("hex");

describe("with sign-in on but no password", () => {
  const server = harness({ AUTH_ENABLED: "true", DASHBOARD_PASSWORD: "" });
  before(() => server.listen());
  after(() => server.close());

  test("the public page still opens, but editing is locked", async () => {
    for (const path of ["/", "/api/leads", "/app.js"]) {
      assert.equal((await server.fetch(origin + path)).status, 200, path);
    }
    const response = await server.fetch(origin + "/api/status", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ leadId: "x", status: "Applied", notes: "" }),
    });
    assert.equal(response.status, 503);
  });
});

describe("with sign-in on and a password", () => {
  const server = harness({ AUTH_ENABLED: "true", DASHBOARD_PASSWORD: PASSWORD });
  const { post, get } = helpers(server);
  const signIn = (password, headers = {}) =>
    post("/login", {
      body: new URLSearchParams({ password }).toString(),
      headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    });
  const session = async () => {
    const response = await signIn(PASSWORD);
    assert.equal(response.status, 303);
    assert.match(response.headers.get("set-cookie"), /^__Host-jlt_session=.*HttpOnly.*Secure/);
    return response.headers.get("set-cookie").split(";")[0];
  };

  before(async () => {
    await server.listen();
  });
  beforeEach(async () => {
    await server.reset();
    await server.getWorker().applyD1Migrations("DB");
  });
  after(() => server.close());

  test("signed-out visitors can read leads but not edit", async () => {
    assert.match(await (await get("/")).text(), /Job leads/);
    assert.match(await (await get("/login-page")).text(), /type="password"/);
    for (const path of ["/api/leads", "/api/status", "/app.js"]) {
      assert.equal((await get(path)).status, 200, path);
    }
    const save = await post("/api/status", { body: JSON.stringify({ leadId: "x", status: "Applied", notes: "" }) });
    assert.equal(save.status, 401);
  });

  test("notes stay private until the owner signs in", async () => {
    const cookie = await session();
    const saved = await post("/api/status", {
      cookie,
      body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "private", lead: { id: "test:1", title: "AI Automation Engineer" } }),
    });
    assert.equal(saved.status, 200);
    const publicView = await (await get("/api/status")).json();
    assert.equal(publicView.saved[0].notes, "");
    assert.equal(publicView.saved[0].has_notes, true);
    assert.equal(publicView.saved[0].status, "Applied");
    const ownerView = await (await get("/api/status", cookie)).json();
    assert.equal(ownerView.saved[0].notes, "private");
  });

  test("wrong passwords are refused and then throttled", async () => {
    for (let i = 0; i < 8; i++) assert.equal((await signIn("not-the-password")).status, 401);
    assert.equal((await signIn(PASSWORD)).status, 429);
  });

  test("signed-in saves are rate limited per client", async () => {
    const cookie = await session();
    const ip = { "cf-connecting-ip": "203.0.113.9" };
    for (let i = 0; i < 60; i++) {
      const response = await post("/api/status", {
        cookie,
        headers: ip,
        body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "" }),
      });
      assert.equal(response.status, 200);
    }
    const over = await post("/api/status", {
      cookie,
      headers: ip,
      body: JSON.stringify({ leadId: "test:1", status: "Applied", notes: "" }),
    });
    assert.equal(over.status, 429);
  });

  test("a signed-in visitor can read leads and sign out", async () => {
    const cookie = await session();
    assert.equal((await get("/api/leads", cookie)).status, 200);
    assert.equal((await post("/logout", { cookie })).status, 303);
    const save = await post("/api/status", { cookie, body: JSON.stringify({ leadId: "x", status: "Applied", notes: "" }) });
    assert.equal(save.status, 401);
  });
});
