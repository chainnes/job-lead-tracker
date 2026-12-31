// Copies the freshly built lead list into D1, so the live site shows new leads
// even before the next Pages deployment finishes.
import { readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";

const payload = await readFile("generated/leads.txt", "utf8");
const escaped = payload.replace(/'/g, "''");
await writeFile(
  ".deploy/sync.sql",
  `INSERT INTO lead_feed (id, payload, updated_at) VALUES (1, '${escaped}', strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))\n` +
    "ON CONFLICT (id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at;\n",
);
const result = spawnSync(
  "wrangler",
  ["d1", "execute", "DB", "--remote", "--config", ".deploy/d1.json", "--file", ".deploy/sync.sql", "--yes"],
  { stdio: "inherit", env: { ...process.env, CI: "true" } },
);
process.exit(result.status ?? 1);
