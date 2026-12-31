import assert from "node:assert/strict";
import { test } from "node:test";
import { ensureDatabase, ensureKv, ensureProject, makeClient } from "../scripts/prepare-deploy.mjs";

function fakeCloudflare() {
  const state = { dbs: [], kvs: [], project: null, calls: [] };
  const reply = (result, status = 200) =>
    Response.json(
      status < 300 ? { success: true, result } : { success: false, errors: [{ code: 8000007, message: "missing" }] },
      { status },
    );
  const fetchImpl = async (url, init) => {
    const path = new URL(url).pathname.replace("/client/v4/accounts/acct", "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    state.calls.push(`${init.method} ${path}`);
    if (path === "/d1/database") {
      if (init.method === "GET") return reply(state.dbs);
      state.dbs.push({ uuid: "db-1", name: body.name });
      return reply(state.dbs[0]);
    }
    if (path.startsWith("/storage/kv/namespaces")) {
      if (init.method === "GET") return reply(state.kvs);
      const created = { id: "kv-1", title: body.title };
      state.kvs.push(created);
      return reply(created);
    }
    if (path === "/pages/projects") {
      state.project = { ...body, subdomain: "job-lead-tracker-abc.pages.dev", deployment_configs: { production: {} } };
      return reply(state.project);
    }
    if (!state.project) return reply(null, 404);
    if (init.method === "PATCH") {
      if (body.deployment_configs.production?.fail_open !== body.deployment_configs.preview?.fail_open) {
        return reply(null, 400);
      }
      Object.assign(state.project.deployment_configs.production, body.deployment_configs.production);
    }
    return reply(state.project);
  };
  return { state, call: makeClient({ token: "t", account: "acct", fetchImpl }) };
}

test("first deploy creates resources, later deploys reuse them", async () => {
  const { state, call } = fakeCloudflare();
  const first = await ensureProject(call, await ensureDatabase(call), await ensureKv(call));
  assert.deepEqual(first, { url: "https://job-lead-tracker-abc.pages.dev", branch: "main", authEnabled: false, hasPassword: false });

  state.project.deployment_configs.production.env_vars = { DASHBOARD_PASSWORD: { type: "secret_text" } };
  state.calls = [];
  const second = await ensureProject(call, await ensureDatabase(call), await ensureKv(call));
  assert.equal(second.hasPassword, true);
  assert.equal(second.authEnabled, false);
  assert.ok(state.calls.every((c) => c.startsWith("GET")));
});

test("permission errors explain which access is needed", async () => {
  const call = makeClient({
    token: "t",
    account: "acct",
    fetchImpl: async () => Response.json({ success: false, errors: [{ code: 10000, message: "Auth" }] }, { status: 403 }),
  });
  await assert.rejects(ensureDatabase(call), /D1 > Edit/);
});
