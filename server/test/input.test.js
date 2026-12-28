import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { jpeg, startServer, stub } from "./helpers.js";

let s, cookie;
before(async () => {
  s = await startServer();
  ({ cookie } = await s.login());
});
after(() => s.stop());

test("SQL injection payloads do nothing", async () => {
  for (const id of ["1 OR 1=1", "1; DROP TABLE alerts", "' UNION SELECT value FROM settings--"]) {
    assert.equal((await s.request(`/api/alerts/${encodeURIComponent(id)}`, { cookie })).status, 404);
  }
  const res = await s.request(`/api/alerts?limit=${encodeURIComponent("1;DROP TABLE alerts")}&offset=-1`, { cookie });
  assert.equal(res.status, 200);
  assert.deepEqual((await res.json()).alerts, []);
});

test("unknown settings, including inherited property names, are refused", async () => {
  for (const key of ["role", "is_admin", "toString", "constructor", "__proto__"]) {
    const res = await s.request("/api/settings", { method: "POST", cookie, body: `{"${key}": 1}`, headers: { "content-type": "application/json" } });
    assert.equal(res.status, 400, key);
  }
});

test("extra fields on zone points are dropped and script payloads are refused", async () => {
  const point = (x, y) => ({ x, y, note: "<script>alert(1)</script>" });
  const ok = await s.request("/api/zone", { method: "POST", cookie, json: { zone: [point(0, 0), point(1, 0), point(1, 1)] } });
  assert.equal(ok.status, 200);
  assert.deepEqual((await (await s.request("/api/zone", { cookie })).json()).zone, [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }]);
  const bad = [{ x: "<img src=x onerror=alert(1)>", y: 0 }, point(1, 0), point(1, 1)];
  assert.equal((await s.request("/api/zone", { method: "POST", cookie, json: { zone: bad } })).status, 400);
  assert.equal((await s.request("/api/zone", { method: "POST", cookie, json: { zone: Array(101).fill(point(0, 0)) } })).status, 400);
});

test("errors never show stack traces, paths or internal addresses", async () => {
  const broken = await stub((req, res) => {
    res.statusCode = 500;
    res.end("Traceback: C:\\secret\\path");
  });
  const b = await startServer({ INFERENCE_SERVICE_URL: broken.url });
  const bCookie = (await b.login()).cookie;
  const responses = [
    await b.upload(bCookie, jpeg()),
    await s.request("/api/settings", { method: "POST", cookie, body: "{bad", headers: { "content-type": "application/json" } }),
    await s.request("/nope"),
  ];
  await b.stop();
  broken.close();
  assert.deepEqual(responses.map((r) => r.status), [502, 400, 404]);
  for (const r of responses) assert.doesNotMatch(await r.text(), /node_modules|secret|127\.0\.0\.1|\\n +at /);
});
