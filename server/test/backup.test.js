import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { jpeg, startServer } from "./helpers.js";

test("a backup taken while the server runs can be restored", async () => {
  const s = await startServer();
  const { cookie } = await s.login();
  const { alert } = await (await s.upload(cookie, jpeg())).json();
  const out = path.join(s.dir, "backups");
  execFileSync(process.execPath, ["scripts/backup.js", out], {
    env: { ...process.env, DOTENV_CONFIG_PATH: "none", DB_PATH: path.join(s.dir, "data", "test.db"), SNAPSHOTS_DIR: path.join(s.dir, "snapshots") },
  });
  await s.stop();

  const copy = path.join(out, fs.readdirSync(out)[0]);
  const restored = await startServer({ DB_PATH: path.join(copy, "vigilant.db"), SNAPSHOTS_DIR: path.join(copy, "snapshots") });
  try {
    assert.equal((await restored.request("/api/alerts", { cookie })).status, 401, "old sessions must not survive in a backup");
    const again = (await restored.login()).cookie;
    assert.equal((await (await restored.request("/api/alerts", { cookie: again })).json()).total, 1);
    assert.equal((await restored.request(alert.snapshot_path, { cookie: again })).status, 200);
  } finally {
    await restored.stop();
  }
});
