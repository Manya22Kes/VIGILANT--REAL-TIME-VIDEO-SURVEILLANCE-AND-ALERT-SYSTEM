import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import Database from "better-sqlite3";
import { jpeg, startServer } from "./helpers.js";

const daysAgo = (days) => {
  const stamp = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().replace(/[:.]/g, "-");
  return `alert_${stamp}.jpg`;
};

// Starts a server once to create its database, then adds an alert for each picture.
async function withPictures(names) {
  const s = await startServer();
  await s.stop();
  const db = new Database(path.join(s.dir, "data", "test.db"));
  for (const name of names) {
    fs.writeFileSync(path.join(s.dir, "snapshots", name), jpeg());
    db.prepare(
      "INSERT INTO alerts (timestamp, severity, confidence, num_detections, snapshot_path) VALUES (?, 'LOW', 0.9, 1, ?)",
    ).run(new Date().toISOString(), `/snapshots/${name}`);
  }
  db.close();
  return s.dir;
}

async function afterRestart(dir, env) {
  const s = await startServer(env, dir);
  const { cookie } = await s.login();
  const { alerts } = await (await s.request("/api/alerts", { cookie })).json();
  await s.stop();
  return { files: fs.readdirSync(path.join(dir, "snapshots")).sort(), paths: alerts.map((a) => a.snapshot_path).reverse() };
}

test("snapshots over 60 days old are deleted, but their alerts and all other files stay", async () => {
  const [old, recent] = [daysAgo(61), daysAgo(59)];
  const dir = await withPictures([old, recent]);
  fs.writeFileSync(path.join(dir, "snapshots", daysAgo(90)), jpeg()); // no alert points to it
  fs.writeFileSync(path.join(dir, "snapshots", "my-photo.jpg"), jpeg());
  fs.utimesSync(path.join(dir, "snapshots", "my-photo.jpg"), 0, 0);

  const { files, paths } = await afterRestart(dir);
  assert.deepEqual(files, [recent, "my-photo.jpg"].sort());
  assert.deepEqual(paths, [null, `/snapshots/${recent}`]);
});

test("0 keeps every snapshot, and a negative value never deletes new ones", async () => {
  const names = [daysAgo(400), daysAgo(0)];
  const dir = await withPictures(names);
  for (const days of ["0", "-5"]) {
    const { files, paths } = await afterRestart(dir, { SNAPSHOT_RETENTION_DAYS: days });
    assert.deepEqual(files, [...names].sort());
    assert.deepEqual(paths, names.map((n) => `/snapshots/${n}`));
  }
});
