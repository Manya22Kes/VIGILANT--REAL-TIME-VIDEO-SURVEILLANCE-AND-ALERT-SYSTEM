import assert from "node:assert/strict";
import path from "node:path";
import { after, before, test } from "node:test";
import Database from "better-sqlite3";
import { PASSWORD, startServer } from "./helpers.js";

let s;
before(async () => (s = await startServer()));
after(() => s.stop());

const withDb = (fn) => {
  const db = new Database(path.join(s.dir, "data", "test.db"));
  try {
    return fn(db);
  } finally {
    db.close();
  }
};

test("every data and admin route refuses an anonymous request", async () => {
  const routes = [
    ["GET", "/api/alerts"], ["GET", "/api/alerts/1"], ["GET", "/api/alerts/1/snapshot"], ["GET", "/api/alerts/export.csv"],
    ["GET", "/api/zone"], ["POST", "/api/zone"], ["GET", "/api/settings"], ["POST", "/api/settings"],
    ["GET", "/api/stats"], ["GET", "/api/system"], ["GET", "/api/sms"], ["POST", "/api/sms/enabled"], ["POST", "/api/sms/test"],
    ["POST", "/api/detect-frame"], ["GET", "/snapshots/any.jpg"], ["GET", "/API/ALERTS"], ["GET", "/api/not-a-route"],
  ];
  for (const [method, url] of routes) {
    assert.equal((await s.request(url, { method })).status, 401, `${method} ${url}`);
  }
});

test("a token signed with the old built-in JWT secret is refused", async () => {
  const forged = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYWRtaW4ifQ.x";
  const res = await s.request("/api/sms", { headers: { authorization: `Bearer ${forged}` } });
  assert.equal(res.status, 401);
});

test("the login cookie is HttpOnly and SameSite=Strict, and only its hash is stored", async () => {
  const { res, cookie } = await s.login();
  assert.equal(res.status, 200);
  assert.match(res.headers.get("set-cookie"), /HttpOnly/);
  assert.match(res.headers.get("set-cookie"), /SameSite=Strict/);
  assert.equal((await s.request("/api/alerts", { cookie })).status, 200);
  const dump = withDb((db) => JSON.stringify([db.prepare("SELECT * FROM sessions").all(), db.prepare("SELECT * FROM settings").all()]));
  assert.ok(!dump.includes(cookie.split("=")[1]), "raw session token found in the database");
  assert.ok(!dump.includes(PASSWORD), "plaintext password found in the database");
  assert.match(dump, /\$2[aby]\$12\$/);
  assert.ok(!s.log().includes(PASSWORD), "plaintext password found in the log");
});

test("logout ends the session on the server", async () => {
  const { cookie } = await s.login();
  assert.equal((await s.request("/api/auth/logout", { method: "POST", cookie })).status, 200);
  assert.equal((await s.request("/api/alerts", { cookie })).status, 401);
});

test("a session expires after 30 idle minutes and after 7 days", async () => {
  const minutes = 60_000;
  for (const [column, age, status] of [
    ["last_seen_at", 29 * minutes, 200],
    ["last_seen_at", 31 * minutes, 401],
    ["created_at", 7 * 24 * 60 * minutes + minutes, 401],
  ]) {
    const { cookie } = await s.login();
    withDb((db) => db.prepare(`UPDATE sessions SET ${column} = ?`).run(Date.now() - age));
    assert.equal((await s.request("/api/zone", { cookie })).status, status, `${column} ${age}`);
  }
});

test("background polling does not keep an idle session alive", async () => {
  const { cookie } = await s.login();
  const old = Date.now() - 20 * 60_000;
  const lastSeen = () => withDb((db) => db.prepare("SELECT MAX(last_seen_at) AS t FROM sessions").get().t);
  withDb((db) => db.prepare("UPDATE sessions SET last_seen_at = ?").run(old));
  for (const url of ["/api/system", "/api/alerts?limit=100", "/api/stats"]) {
    assert.equal((await s.request(url, { cookie })).status, 200);
  }
  assert.equal(lastSeen(), old);
  await s.request("/api/zone", { cookie });
  assert.ok(lastSeen() > old);
});

test("state-changing requests from another or missing origin are refused", async () => {
  const { cookie } = await s.login();
  for (const origin of ["https://evil.com", "http://localhost:5173.evil.com", "null", null]) {
    const res = await s.request("/api/settings", { method: "POST", cookie, origin, json: { cooldownSeconds: 99 } });
    assert.equal(res.status, 403, String(origin));
  }
  assert.equal((await s.request("/api/settings", { method: "POST", cookie, json: { cooldownSeconds: 11 } })).status, 200);
});

test("CORS answers only the allowed origin", async () => {
  const ok = await s.request("/health");
  assert.equal(ok.headers.get("access-control-allow-origin"), "http://localhost:5173");
  assert.equal(ok.headers.get("access-control-allow-credentials"), "true");
  const evil = await s.request("/health", { origin: "https://evil.com" });
  assert.equal(evil.headers.get("access-control-allow-origin"), null);
});

test("changing the password signs out existing sessions", async () => {
  const { cookie } = await s.login();
  await s.stop();
  s = await startServer({ ADMIN_PASSWORD: "another-test-only-password" }, s.dir);
  assert.equal((await s.request("/api/alerts", { cookie })).status, 401);
});
