import crypto from "node:crypto";
import { db } from "../db.js";

// Server-side sessions: the browser holds a random token in an HttpOnly cookie, the
// database holds only its SHA-256, so a copy of the database cannot be used to log in.
export const ABSOLUTE_MS = 7 * 24 * 60 * 60 * 1000;
export const IDLE_MS = 30 * 60 * 1000;

const insert = db.prepare("INSERT INTO sessions (token_hash, created_at, last_seen_at) VALUES (?, ?, ?)");
const select = db.prepare("SELECT created_at, last_seen_at FROM sessions WHERE token_hash = ?");
const touch = db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?");
const remove = db.prepare("DELETE FROM sessions WHERE token_hash = ?");
const purge = db.prepare("DELETE FROM sessions WHERE created_at < ? OR last_seen_at < ?");

const hash = (token) => crypto.createHash("sha256").update(token).digest("hex");

export function createSession() {
  const now = Date.now();
  purge.run(now - ABSOLUTE_MS, now - IDLE_MS);
  const token = crypto.randomBytes(32).toString("base64url");
  insert.run(hash(token), now, now);
  return token;
}

// `active: false` checks the session without counting the request as user activity.
export function isSessionValid(token, { active = true } = {}) {
  if (!token) return false;
  const id = hash(token);
  const row = select.get(id);
  if (!row) return false;
  const now = Date.now();
  if (now - row.created_at > ABSOLUTE_MS || now - row.last_seen_at > IDLE_MS) {
    remove.run(id);
    return false;
  }
  if (active) touch.run(now, id);
  return true;
}

export function destroySession(token) {
  if (token) remove.run(hash(token));
}

export function destroyAllSessions() {
  db.exec("DELETE FROM sessions");
}
