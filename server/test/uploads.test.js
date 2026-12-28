import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { jpeg, startServer } from "./helpers.js";

let s, cookie;
before(async () => {
  s = await startServer({ SNAPSHOT_QUOTA_MB: "0.001", ALERT_COOLDOWN_SECONDS: "1" });
  ({ cookie } = await s.login());
});
after(() => s.stop());

test("a file that only claims to be an image is refused, whatever its type or name", async () => {
  const html = Buffer.from("<script>alert(1)</script>");
  for (const [type, name] of [["image/jpeg", "x.jpg"], ["image/svg+xml", "x.svg"], ["text/html", "x.html"]]) {
    assert.equal((await s.upload(cookie, html, type, name)).status, 400);
  }
  assert.deepEqual(fs.readdirSync(path.join(s.dir, "snapshots")), []);
});

test("5 MB is accepted and one byte more is refused", async () => {
  assert.equal((await s.upload(cookie, jpeg(5 * 1024 * 1024 + 1))).status, 413);
  assert.equal((await s.upload(cookie, jpeg(5 * 1024 * 1024))).status, 200);
});

test("snapshots get random names, need a login, and stop at the storage quota", async () => {
  await new Promise((r) => setTimeout(r, 1100));
  const { alert } = await (await s.upload(cookie, jpeg(600), "text/html", "../../evil.html")).json();
  assert.match(alert.snapshot_path, /^\/snapshots\/alert_[\dTZ-]+_[0-9a-f-]{36}\.jpg$/);

  const view = await s.request(alert.snapshot_path, { cookie });
  assert.equal(view.status, 200);
  assert.equal(view.headers.get("content-type"), "image/jpeg");
  assert.equal((await s.request(alert.snapshot_path)).status, 401);
  assert.equal((await s.request(`/api/alerts/${alert.id}/snapshot`)).status, 401);

  await new Promise((r) => setTimeout(r, 1100));
  const full = await (await s.upload(cookie, jpeg(600))).json();
  assert.ok(full.alert, "the alert must still be logged when storage is full");
  assert.equal(full.alert.snapshot_path, null);
});

test("snapshot paths cannot escape the folder", async () => {
  for (const p of ["/snapshots/..%2fdata%2ftest.db", "/snapshots/%2e%2e/data/test.db", "/snapshots/..%5cdata%5ctest.db", "/snapshots/"]) {
    assert.ok([400, 403, 404].includes((await s.request(p, { cookie })).status), p);
  }
});
