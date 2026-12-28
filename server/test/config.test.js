import assert from "node:assert/strict";
import { test } from "node:test";
import { startServer } from "./helpers.js";

const refused = async (env, message) => {
  const s = await startServer(env);
  await s.stop();
  assert.equal(s.base, null, "server started but should have refused");
  assert.equal(s.exitCode(), 1);
  assert.match(s.log(), message);
};

test("does not start without a password", () => refused({ ADMIN_PASSWORD: "" }, /ADMIN_PASSWORD must be set/));
test("does not start with a short password", () => refused({ ADMIN_PASSWORD: "elevenchars" }, /at least 12/));
test("does not start with a wildcard CORS origin", () => refused({ CORS_ORIGIN: "*" }, /exact origin/));
test("production needs an explicit https CORS origin", async () => {
  await refused({ NODE_ENV: "production" }, /CORS_ORIGIN must be set/);
  await refused({ NODE_ENV: "production", CORS_ORIGIN: "http://app.example.com" }, /must use https/);
});
test("production needs two-factor", () =>
  refused({ NODE_ENV: "production", CORS_ORIGIN: "https://app.example.com" }, /ADMIN_TOTP_SECRET must be/));
