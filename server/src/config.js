import path from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

const csv = (v) => (v || "").split(",").map((s) => s.trim()).filter(Boolean);
const numberOr = (v, fallback) => (v !== undefined && v !== "" && Number.isFinite(Number(v)) ? Number(v) : fallback);

const isProduction = process.env.NODE_ENV === "production";

export const config = {
  isProduction,
  port: Number(process.env.PORT || 4000),
  // Only this machine can connect unless HOST is changed (0.0.0.0 = every network interface).
  host: process.env.HOST || "127.0.0.1",
  // Number of reverse proxies in front of the API. Needed for real client addresses (login
  // lockout, rate limits) and to recognise https. Leave at 0 when there is no proxy.
  trustProxy: numberOr(process.env.TRUST_PROXY, 0),
  inferenceServiceUrl: process.env.INFERENCE_SERVICE_URL || "http://localhost:8001",
  // Shared secret for the inference service. Needed when it runs on another machine.
  inferenceApiKey: process.env.INFERENCE_API_KEY || "",
  confidenceThreshold: Number(process.env.CONFIDENCE_THRESHOLD || 0.5),
  alertCooldownSeconds: Number(process.env.ALERT_COOLDOWN_SECONDS || 10),
  // Weapon alerts: own confidence cut-offs and cooldown. A weapon must be seen in this many
  // of the last weaponWindowFrames frames before an alert fires (set to 1 to disable). They
  // need not be consecutive: a moving knife blurs and drops out of single frames.
  weaponConfidenceThreshold: Number(process.env.WEAPON_CONFIDENCE_THRESHOLD || 0.5),
  knifeConfidenceThreshold: Number(process.env.KNIFE_CONFIDENCE_THRESHOLD || 0.05),
  weaponCooldownSeconds: Number(process.env.WEAPON_COOLDOWN_SECONDS || 5),
  weaponMinFrames: Math.max(1, Number(process.env.WEAPON_MIN_FRAMES || 2)),
  weaponWindowFrames: Math.max(1, Number(process.env.WEAPON_WINDOW_FRAMES || 4)),
  // Crowd alerts: raised when this many people are in view (live-adjustable from the UI).
  // People are counted at a lower confidence than zone alerts use, because partly hidden
  // and distant people in a crowd score lower. Must be seen in N consecutive frames.
  crowdThreshold: Number(process.env.CROWD_THRESHOLD || 4),
  crowdConfidence: Number(process.env.CROWD_CONFIDENCE || 0.35),
  crowdMinConsecutiveFrames: Math.max(1, Number(process.env.CROWD_MIN_CONSECUTIVE_FRAMES || 2)),
  // Image size the models run at. Larger finds smaller/farther people but is slower.
  detectionSize: Number(process.env.INFERENCE_IMGSZ || 640),
  // 1 = when a scene already has several people, re-scan it in tiles to find more of them
  // in a crowd (slower on those frames). Live-adjustable from the UI.
  denseCounting: Number(process.env.DENSE_COUNTING ?? 1),
  dwellGapSeconds: Number(process.env.DWELL_GAP_SECONDS || 3),
  dbPath: process.env.DB_PATH || path.join(ROOT, "data", "vigilant.db"),
  snapshotsDir: process.env.SNAPSHOTS_DIR || path.join(ROOT, "snapshots"),
  // Snapshots stop being saved (alerts are still logged) once the folder reaches this size.
  snapshotQuotaBytes: numberOr(process.env.SNAPSHOT_QUOTA_MB, 2048) * 1024 * 1024,
  // Snapshots older than this many days are deleted; their alerts stay. 0 = keep forever.
  snapshotRetentionDays: numberOr(process.env.SNAPSHOT_RETENTION_DAYS, 60),
  // Frontends allowed to call the API with the login cookie (comma separated, exact match).
  corsOrigins: csv(process.env.CORS_ORIGIN || (isProduction ? "" : "http://localhost:5173")),
  adminPassword: process.env.ADMIN_PASSWORD || "",
  // Two-factor secret for the admin login (npm run totp:new). Required in production.
  totpSecret: (process.env.ADMIN_TOTP_SECRET || "").replace(/[\s=]/g, "").toUpperCase(),
  hibpUrl: process.env.HIBP_URL || "https://api.pwnedpasswords.com",
  // Optional Cloudflare Turnstile captcha on the login form. On when both keys are set.
  turnstile: {
    siteKey: process.env.TURNSTILE_SITE_KEY || "",
    secretKey: process.env.TURNSTILE_SECRET_KEY || "",
    verifyUrl: process.env.TURNSTILE_VERIFY_URL || "https://challenges.cloudflare.com/turnstile/v0/siteverify",
  },
  // SMS alerts through textbee.dev (an Android phone with the TextBee app is the gateway).
  // Off unless both TEXTBEE_API_KEY and SMS_RECIPIENTS are set. The free plan allows
  // 50 SMS a day / 300 a month and every recipient counts as one, hence the limits below.
  sms: {
    apiKey: process.env.TEXTBEE_API_KEY || "",
    baseUrl: (process.env.TEXTBEE_BASE_URL || "https://api.textbee.dev/api/v1").replace(/\/+$/, ""),
    deviceId: process.env.TEXTBEE_DEVICE_ID || "",
    recipients: csv(process.env.SMS_RECIPIENTS),
    minSeverity: (process.env.SMS_MIN_SEVERITY || "HIGH").toUpperCase(),
    alertTypes: csv(process.env.SMS_ALERT_TYPES || "weapon,zone_intrusion,crowd").map((t) => t.toLowerCase()),
    cooldownSeconds: numberOr(process.env.SMS_COOLDOWN_SECONDS, 300),
    dailyLimit: numberOr(process.env.SMS_DAILY_LIMIT, 40),
  },
};

// Refuse to start on a missing or unsafe setting instead of running with a weak default.
const problems = [];
if (config.adminPassword.length < 12) {
  problems.push("ADMIN_PASSWORD must be set and at least 12 characters long");
}
if (Buffer.byteLength(config.adminPassword) > 72) {
  problems.push("ADMIN_PASSWORD must be at most 72 bytes (bcrypt ignores anything after that)");
}
if (config.totpSecret ? !/^[A-Z2-7]{26,}$/.test(config.totpSecret) : isProduction) {
  problems.push("ADMIN_TOTP_SECRET must be a base32 secret of 26+ characters (create one with: npm run totp:new)");
}
if (Boolean(config.turnstile.siteKey) !== Boolean(config.turnstile.secretKey)) {
  problems.push("TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY must be set together");
}
if (config.corsOrigins.length === 0) {
  problems.push("CORS_ORIGIN must be set to the address of the frontend");
}
for (const origin of config.corsOrigins) {
  if (!URL.canParse(origin) || new URL(origin).origin !== origin) {
    problems.push(`CORS_ORIGIN "${origin}" must be an exact origin such as https://app.example.com (no wildcard, path or trailing slash)`);
  } else if (isProduction && !origin.startsWith("https://")) {
    problems.push(`CORS_ORIGIN "${origin}" must use https in production`);
  }
}
if (problems.length > 0) {
  console.error(`Refusing to start. Fix these in server/.env:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  process.exit(1);
}
if (!config.totpSecret) {
  console.warn("ADMIN_TOTP_SECRET is not set - login uses the password only. Production refuses to start like this.");
}

export const DEFAULT_ZONE = [
  { x: 0.2, y: 0.2 },
  { x: 0.8, y: 0.2 },
  { x: 0.8, y: 0.8 },
  { x: 0.2, y: 0.8 },
];
