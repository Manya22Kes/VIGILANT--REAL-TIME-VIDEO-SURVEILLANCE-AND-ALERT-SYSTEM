import { Router } from "express";
import bcrypt from "bcryptjs";
import { ipKeyGenerator } from "express-rate-limit";
import { config } from "../config.js";
import { statements } from "../db.js";
import { captchaPassed } from "../lib/captcha.js";
import { verifyTotp } from "../lib/totp.js";
import { createSession, destroySession, destroyAllSessions, isSessionValid } from "../lib/sessions.js";
import { SESSION_COOKIE, cookieOptions, sessionToken } from "../middleware/requireAuth.js";

export const authRouter = Router();

// Only a bcrypt hash of ADMIN_PASSWORD is kept. When the password in .env changes, the
// stored hash no longer matches and every existing session is signed out.
const HASH_KEY = "admin_password_hash";
let adminPasswordHash = statements.getSetting.get(HASH_KEY)?.value;
if (!adminPasswordHash || !bcrypt.compareSync(config.adminPassword, adminPasswordHash)) {
  adminPasswordHash = bcrypt.hashSync(config.adminPassword, 12);
  destroyAllSessions();
  statements.setSetting.run({ key: HASH_KEY, value: adminPasswordHash });
}

// Brute-force protection: after 5 failures from one address the login locks for a minute,
// and every further failure doubles the lock, up to an hour. A successful login clears it.
const FREE_ATTEMPTS = 5;
const BASE_LOCK_MS = 60 * 1000;
const MAX_LOCK_MS = 60 * 60 * 1000;
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;
const failedLogins = new Map(); // address -> { count, lockedUntil, lastAt }

function lockedForMs(key) {
  return Math.max(0, (failedLogins.get(key)?.lockedUntil ?? 0) - Date.now());
}

function recordAttempt(key) {
  const now = Date.now();
  for (const [k, e] of failedLogins) if (now - e.lastAt > FORGET_AFTER_MS) failedLogins.delete(k);
  const count = (failedLogins.get(key)?.count ?? 0) + 1;
  const lock = count >= FREE_ATTEMPTS ? Math.min(BASE_LOCK_MS * 2 ** (count - FREE_ATTEMPTS), MAX_LOCK_MS) : 0;
  failedLogins.set(key, { count, lockedUntil: now + lock, lastAt: now });
  return count;
}

const TOTP_STEP_KEY = "totp_last_step";
const lastTotpStep = () => Number(statements.getSetting.get(TOTP_STEP_KEY)?.value ?? 0);

authRouter.post("/login", async (req, res, next) => {
  try {
    const { password, code, captcha } = req.body || {};
    const key = ipKeyGenerator(req.ip); // groups an IPv6 /56, so rotating addresses does not help

    const lockMs = lockedForMs(key);
    if (lockMs > 0) {
      res.set("Retry-After", String(Math.ceil(lockMs / 1000)));
      return res.status(429).json({ error: "too many failed attempts, try again later" });
    }
    if (typeof password !== "string" || !password) {
      return res.status(400).json({ error: "password is required" });
    }
    if (!(await captchaPassed(captcha))) {
      return res.status(403).json({ error: "captcha check failed" });
    }

    // Counted before the slow check, so parallel guesses cannot all slip in under the limit.
    const attempts = recordAttempt(key);
    const passwordOk = await bcrypt.compare(password, adminPasswordHash);
    const totpStep = config.totpSecret ? verifyTotp(config.totpSecret, code, lastTotpStep()) : 0;
    if (!passwordOk || totpStep === null) {
      console.warn(`[auth] failed login from ${req.ip} (attempt ${attempts})`);
      // Never says which of the two was wrong.
      return res.status(401).json({ error: config.totpSecret ? "incorrect password or code" : "incorrect password" });
    }
    failedLogins.delete(key);
    if (totpStep) statements.setSetting.run({ key: TOTP_STEP_KEY, value: String(totpStep) });

    destroySession(sessionToken(req));
    res.cookie(SESSION_COOKIE, createSession(), cookieOptions);
    console.log(`[auth] admin logged in from ${req.ip}`);
    res.json({ authenticated: true });
  } catch (err) {
    next(err);
  }
});

// Lets the UI find out after a refresh whether the cookie (which it cannot read) is valid,
// and what the login form has to ask for.
authRouter.get("/session", (req, res) => {
  res.json({
    authenticated: isSessionValid(sessionToken(req)),
    codeRequired: Boolean(config.totpSecret),
    captchaSiteKey: config.turnstile.siteKey || null,
  });
});

authRouter.post("/logout", (req, res) => {
  destroySession(sessionToken(req));
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  res.json({ authenticated: false });
});
