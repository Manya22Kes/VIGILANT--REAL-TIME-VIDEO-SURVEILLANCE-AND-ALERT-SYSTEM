import { config } from "../config.js";
import { isSessionValid } from "../lib/sessions.js";

// __Host- makes the browser insist on Secure, Path=/ and no Domain. It needs HTTPS, so
// it is only used in production.
export const SESSION_COOKIE = config.isProduction ? "__Host-vigilant_session" : "vigilant_session";
export const cookieOptions = { httpOnly: true, secure: config.isProduction, sameSite: "strict", path: "/" };

// The UI polls these on a timer, so they must not keep an abandoned session alive.
const BACKGROUND_POLLS = new Set(["/api/system", "/api/alerts", "/api/stats"]);

export function sessionToken(req) {
  for (const part of (req.headers.cookie || "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === SESSION_COOKIE) return part.slice(eq + 1).trim();
  }
  return null;
}

export function requireAuth(req, res, next) {
  const path = (req.baseUrl + req.path).replace(/\/+$/, "");
  const active = !(req.method === "GET" && BACKGROUND_POLLS.has(path));
  if (!isSessionValid(sessionToken(req), { active })) {
    return res.status(401).json({ error: "login required" });
  }
  next();
}

// CSRF: browsers always send Origin on state-changing requests, so anything that is not
// from an allowed frontend is refused. This backs up the SameSite=Strict cookie.
export function requireAllowedOrigin(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  if (!config.corsOrigins.includes(req.headers.origin)) {
    return res.status(403).json({ error: "origin not allowed" });
  }
  next();
}
