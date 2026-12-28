import assert from "node:assert/strict";
import { test } from "node:test";
import { jpeg, startServer, stub } from "./helpers.js";

const using = async (env, fn) => {
  const s = await startServer(env);
  try {
    assert.ok(s.base, s.log());
    await fn(s);
  } finally {
    await s.stop();
  }
};

test("security headers are on every response, including errors", () =>
  using({}, async (s) => {
    for (const url of ["/health", "/api/alerts", "/nope"]) {
      const { headers } = await s.request(url);
      assert.equal(headers.get("content-security-policy"), "default-src 'none';frame-ancestors 'none'");
      assert.match(headers.get("strict-transport-security"), /max-age=\d{8}/);
      assert.equal(headers.get("x-content-type-options"), "nosniff");
      assert.equal(headers.get("x-frame-options"), "DENY");
      assert.equal(headers.get("referrer-policy"), "no-referrer");
      assert.match(headers.get("permissions-policy"), /camera=\(\)/);
      assert.equal(headers.get("cache-control"), "no-store");
      assert.equal(headers.get("x-powered-by"), null);
    }
  }));

test("sensitive paths are not served", () =>
  using({}, async (s) => {
    const paths = ["/.env", "/.git/config", "/storage", "/backup.sql", "/data/vigilant.db", "/phpinfo.php", "/swagger", "/docs", "/openapi.json", "/debug", "/"];
    for (const p of paths) assert.equal((await s.request(p)).status, 404, p);
  }));

test("a redirect parameter is ignored", () =>
  using({}, async (s) => {
    const { res } = await s.login();
    assert.equal(res.headers.get("location"), null);
    for (const url of ["/health?next=https://evil.com", "/?returnUrl=https://evil.com", "//evil.com/%2e%2e"]) {
      const r = await fetch(s.base + url, { redirect: "manual" });
      assert.ok(r.status === 200 || r.status === 404, url);
      assert.equal(r.headers.get("location"), null);
    }
  }));

test("detection, SMS test and the API as a whole are rate limited", () =>
  using({}, async (s) => {
    const { cookie } = await s.login();
    const count = async (n, send) => {
      const statuses = [];
      for (let i = 0; i < n; i += 20) {
        statuses.push(...(await Promise.all(Array.from({ length: Math.min(20, n - i) }, send))).map((r) => r.status));
      }
      return statuses.filter((x) => x === 429).length;
    };
    assert.equal(await count(7, () => s.request("/api/sms/test", { method: "POST", cookie })), 2);
    assert.equal(await count(302, () => s.upload(cookie, jpeg())), 2);
    assert.ok((await count(320, () => s.request("/api/zone", { cookie }))) > 0);
  }));

test("a spoofed X-Forwarded-For does not dodge the login lockout", () =>
  using({}, async (s) => {
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const res = await s.request("/api/auth/login", { method: "POST", json: { password: "wrong-password" }, headers: { "x-forwarded-for": `203.0.113.${i}` } });
      statuses.push(res.status);
    }
    assert.deepEqual(statuses, [401, 401, 401, 401, 401, 429]);
  }));

test("production refuses plain http and sets a Secure __Host- cookie over https", async () => {
  const { base32Encode, currentStep, totpCode } = await import("../src/lib/totp.js");
  const secret = base32Encode(Buffer.from("test-secret-20-bytes"));
  const env = { NODE_ENV: "production", CORS_ORIGIN: "https://app.example.com", ADMIN_TOTP_SECRET: secret, TRUST_PROXY: "1" };
  await using(env, async (s) => {
    assert.equal((await s.request("/health")).status, 200);
    assert.equal((await s.request("/api/auth/session")).status, 403);
    const res = await s.request("/api/auth/login", {
      method: "POST",
      origin: "https://app.example.com",
      headers: { "x-forwarded-proto": "https", "x-forwarded-for": "203.0.113.9" },
      json: { password: "correct-horse-test-only", code: totpCode(secret, currentStep()) },
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("set-cookie"), /^__Host-vigilant_session=[^;]+; Path=\/; HttpOnly; Secure; SameSite=Strict$/);
  });
});

test("the inference key is sent when configured", async () => {
  const seen = [];
  const inference = await stub((req, res) => {
    seen.push(req.headers["x-inference-key"]);
    res.end("{}");
  });
  await using({ INFERENCE_SERVICE_URL: inference.url, INFERENCE_API_KEY: "test-key" }, async (s) => {
    const { cookie } = await s.login();
    await s.request("/api/system", { cookie });
  });
  inference.close();
  assert.deepEqual(seen, ["test-key"]);
});
