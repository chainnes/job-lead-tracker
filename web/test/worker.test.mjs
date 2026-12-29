import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { createTestHarness } from "wrangler";

// Runs the built dist/_worker.js in the local Workers runtime with a local D1.
const PASSWORD = randomBytes(12).toString("hex");

function harness(secrets) {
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
          vars: secrets,
        },
      },
    ],
  });
}

describe("without a password secret", () => {
  const server = harness({});
  before(() => server.listen());
  after(() => server.close());

  test("every page stays locked", async () => {
    for (const path of ["/", "/api/leads", "/app.js"]) {
      const response = await server.fetch(path);
      assert.equal(response.status, 503);
      assert.match(await response.text(), /Dashboard locked/);
    }
  });
});

describe("with a password secret", () => {
  const server = harness({ DASHBOARD_PASSWORD: PASSWORD });
  const origin = "https://job-lead-tracker.pages.dev";

  const post = (path, { body, headers = {}, cookie } = {}) =>
    server.fetch(origin + path, {
      method: "POST",
      redirect: "manual",
      body,
      headers: { origin, ...(cookie ? { cookie } : {}), ...headers },
    });
  const get = (path, cookie) => server.fetch(origin + path, { headers: cookie ? { cookie } : {} });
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

  test("signed-out visitors see only the sign-in form", async () => {
    const page = await get("/");
    assert.match(await page.text(), /type="password"/);
    assert.equal(page.headers.get("cache-control"), "private, no-store");
    for (const path of ["/api/leads", "/api/status", "/app.js", "/leads.json"]) {
      assert.equal((await get(path)).status, 401, path);
    }
    assert.equal((await get("/api/leads", `__Host-jlt_session=${"a".repeat(64)}`)).status, 401);
  });

  test("wrong passwords are refused and then throttled", async () => {
    for (let i = 0; i < 8; i++) assert.equal((await signIn("not-the-password")).status, 401);
    assert.equal((await signIn(PASSWORD)).status, 429);
  });

  test("cross-site posts are refused", async () => {
    const response = await signIn(PASSWORD, { origin: "https://evil.example" });
    assert.equal(response.status, 403);
  });

  test("status and notes are saved and validated", async () => {
    const cookie = await session();
    assert.match(await (await get("/", cookie)).text(), /Collected leads/);
    const { leads } = await (await get("/api/leads", cookie)).json();
    assert.ok(Array.isArray(leads));

    const lead = { id: "test:1", title: "AI Engineer", url: "javascript:alert(1)", bucket: "match" };
    const save = (data) =>
      post("/api/status", { cookie, body: JSON.stringify({ leadId: lead.id, lead, notes: "", ...data }) });
    assert.equal((await save({ status: "Bogus" })).status, 400);
    assert.equal((await save({ status: "Applied", notes: "Sent CV" })).status, 200);

    let { saved } = await (await get("/api/status", cookie)).json();
    assert.equal(saved[0].status, "Applied");
    assert.equal(saved[0].notes, "Sent CV");
    assert.equal(saved[0].snapshot.url, "");

    await save({ status: "New" });
    ({ saved } = await (await get("/api/status", cookie)).json());
    assert.equal(saved.length, 0);
  });

  test("signing out ends the session", async () => {
    const cookie = await session();
    assert.equal((await post("/logout", { cookie })).status, 303);
    assert.equal((await get("/api/leads", cookie)).status, 401);
  });
});
