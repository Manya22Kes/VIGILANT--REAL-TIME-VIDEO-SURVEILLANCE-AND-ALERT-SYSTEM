import assert from "node:assert/strict";
import crypto from "node:crypto";
import { test } from "node:test";
import { base32Decode, base32Encode, currentStep, totpCode, verifyTotp } from "../src/lib/totp.js";
import { PASSWORD, startServer, stub } from "./helpers.js";

const using = async (env, fn) => {
  const s = await startServer(env);
  try {
    assert.ok(s.base, s.log());
    await fn(s);
  } finally {
    await s.stop();
  }
};
const attempt = (s, json) => s.request("/api/auth/login", { method: "POST", json });

test("TOTP matches the RFC 6238 test vectors", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));
  assert.equal(base32Decode(secret).toString(), "12345678901234567890");
  assert.equal(totpCode(secret, Math.floor(59 / 30)), "287082");
  assert.equal(totpCode(secret, Math.floor(1111111109 / 30)), "081804");
  assert.equal(totpCode(secret, Math.floor(20000000000 / 30)), "353130");
  assert.equal(verifyTotp(secret, totpCode(secret, currentStep() - 5)), null);
});

test("repeated wrong passwords lock the login, even for the right password", () =>
  using({}, async (s) => {
    for (let i = 0; i < 5; i++) assert.equal((await attempt(s, { password: "wrong-password" })).status, 401);
    const locked = await attempt(s, { password: PASSWORD });
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get("retry-after")) > 50);
    assert.match(s.log(), /\[auth\] failed login from/);
  }));

test("parallel guesses cannot get past the limit", () =>
  using({}, async (s) => {
    const all = await Promise.all(Array.from({ length: 30 }, () => attempt(s, { password: "wrong-password" })));
    assert.equal(all.filter((r) => r.status === 401).length, 5);
    assert.equal(all.filter((r) => r.status === 429).length, 25);
  }));

test("with two-factor on, login needs a valid, unused code and does not say what was wrong", async () => {
  const secret = base32Encode(crypto.randomBytes(20));
  await using({ ADMIN_TOTP_SECRET: secret }, async (s) => {
    assert.equal((await (await s.request("/api/auth/session")).json()).codeRequired, true);
    const code = totpCode(secret, currentStep());
    const bodies = [];
    for (const json of [{ password: PASSWORD }, { password: PASSWORD, code: "abcdef" }, { password: "wrong-password", code }]) {
      const res = await attempt(s, json);
      assert.equal(res.status, 401);
      bodies.push(await res.text());
    }
    assert.equal(new Set(bodies).size, 1);
    assert.equal((await attempt(s, { password: PASSWORD, code })).status, 200);
    assert.equal((await attempt(s, { password: PASSWORD, code })).status, 401, "a used code worked again");
  });
});

test("with the captcha on, a missing or invalid token is refused", async () => {
  const verifier = await stub((req, res, body) => res.end(JSON.stringify({ success: JSON.parse(body).response === "good" })));
  const keys = { TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" };
  await using({ ...keys, TURNSTILE_VERIFY_URL: verifier.url }, async (s) => {
    assert.equal((await attempt(s, { password: PASSWORD })).status, 403);
    assert.equal((await attempt(s, { password: PASSWORD, captcha: "bad" })).status, 403);
    assert.equal((await attempt(s, { password: PASSWORD, captcha: "good" })).status, 200);
  });
  verifier.close();
  await using({ ...keys, TURNSTILE_VERIFY_URL: verifier.url }, async (s) => {
    assert.equal((await attempt(s, { password: PASSWORD, captcha: "good" })).status, 403, "must fail closed");
  });
});

test("does not start with a password from a known breach", async () => {
  const password = "leaked-test-password";
  const suffix = crypto.createHash("sha1").update(password).digest("hex").toUpperCase().slice(5);
  const hibp = await stub((req, res) => res.end(`${suffix}:42`));
  const s = await startServer({ ADMIN_PASSWORD: password, HIBP_URL: hibp.url });
  await s.stop();
  hibp.close();
  assert.equal(s.base, null);
  assert.match(s.log(), /known data breaches/);
});
