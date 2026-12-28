import { Router } from "express";
import bcrypt from "bcryptjs";
import { config } from "../config.js";
import { statements } from "../db.js";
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

// Basic brute-force protection: after 10 wrong passwords from one address, block that
// address for 15 minutes. Successful logins clear the count.
const MAX_FAILED_LOGINS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const failedLogins = new Map(); // ip -> { count, resetAt }

function isBlocked(ip) {
  const entry = failedLogins.get(ip);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    failedLogins.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILED_LOGINS;
}

function recordFailure(ip) {
  const entry = failedLogins.get(ip);
  if (!entry || Date.now() > entry.resetAt) {
    failedLogins.set(ip, { count: 1, resetAt: Date.now() + LOGIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

authRouter.post("/login", (req, res) => {
  const { password } = req.body || {};

  if (isBlocked(req.ip)) {
    return res.status(429).json({ error: "too many failed attempts, try again later" });
  }

  if (typeof password !== "string" || !password) {
    return res.status(400).json({ error: "password is required" });
  }
  if (!bcrypt.compareSync(password, adminPasswordHash)) {
    recordFailure(req.ip);
    return res.status(401).json({ error: "incorrect password" });
  }
  failedLogins.delete(req.ip);

  destroySession(sessionToken(req));
  res.cookie(SESSION_COOKIE, createSession(), cookieOptions);
  res.json({ authenticated: true });
});

// Lets the UI find out after a refresh whether the cookie (which it cannot read) is valid.
authRouter.get("/session", (req, res) => {
  res.json({ authenticated: isSessionValid(sessionToken(req)) });
});

authRouter.post("/logout", (req, res) => {
  destroySession(sessionToken(req));
  res.clearCookie(SESSION_COOKIE, cookieOptions);
  res.json({ authenticated: false });
});
