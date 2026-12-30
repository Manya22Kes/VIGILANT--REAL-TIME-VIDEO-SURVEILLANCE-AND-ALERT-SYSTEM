import express from "express";
import multer from "multer";
import cors from "cors";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import { config } from "./config.js";
import "./db.js"; // ensures schema exists before routes touch it
import { requireAuth, requireAllowedOrigin } from "./middleware/requireAuth.js";
import { authRouter } from "./routes/auth.js";
import { detectRouter } from "./routes/detect.js";
import { alertsRouter } from "./routes/alerts.js";
import { zoneRouter } from "./routes/zone.js";
import { statsRouter } from "./routes/stats.js";
import { systemRouter } from "./routes/system.js";
import { settingsRouter } from "./routes/settings.js";
import { smsRouter } from "./routes/sms.js";
import { isPasswordLeaked } from "./lib/leakedPassword.js";
import { deleteOldSnapshots } from "./lib/snapshotStore.js";

const app = express();
app.set("trust proxy", config.trustProxy);

// The API only serves JSON, CSV and images, so nothing in a response may ever run or be framed.
app.use(
  helmet({
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: "same-site" }, // the UI is another port or subdomain
    referrerPolicy: { policy: "no-referrer" },
    xFrameOptions: { action: "deny" },
  }),
);
app.use((req, res, next) => {
  res.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.set("Cache-Control", "no-store"); // footage and alerts must not stay in shared caches
  // Production is https only. TLS ends at the reverse proxy, which TRUST_PROXY must cover.
  if (config.isProduction && !req.secure && req.path !== "/health") {
    return res.status(403).json({ error: "https is required" });
  }
  next();
});

app.use(cors({ origin: config.corsOrigins, credentials: true }));
app.use(requireAllowedOrigin);

// Per address and minute. The live feed sends at most 4 frames a second (240 a minute).
const limit = (max, minutes = 1) =>
  rateLimit({
    windowMs: minutes * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "too many requests, slow down" },
  });
app.use(["/api", "/snapshots"], limit(600));
app.use("/api/auth/login", limit(30, 15));
app.use("/api/detect-frame", limit(300));
app.use("/api/sms/test", limit(5, 10));

app.use(express.json());

// Public: only the health check and login. Everything registered after requireAuth needs
// a session, so a new /api route is protected unless someone deliberately moves it up here.
app.get("/health", (req, res) => res.json({ status: "ok" }));
app.use("/api/auth", authRouter);
app.use(["/api", "/snapshots"], requireAuth);

app.use("/snapshots", express.static(config.snapshotsDir, { index: false, redirect: false, cacheControl: false }));
app.use("/api/detect-frame", detectRouter);
app.use("/api/alerts", alertsRouter);
app.use("/api/zone", zoneRouter);
app.use("/api/stats", statsRouter);
app.use("/api/system", systemRouter);
app.use("/api/settings", settingsRouter);
app.use("/api/sms", smsRouter);
app.use((req, res) => res.status(404).json({ error: "not found" }));

// Client mistakes (oversized upload, wrong form field, malformed JSON) are 4xx, not 500.
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: err.message });
  }
  if (err.status && err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.message });
  }
  console.error(err);
  res.status(500).json({ error: "internal server error" });
});

const leaked = await isPasswordLeaked(config.adminPassword);
if (leaked) {
  console.error("Refusing to start: ADMIN_PASSWORD appears in known data breaches. Choose a different one in server/.env.");
  process.exit(1);
}
if (leaked === null) console.warn("Could not reach Have I Been Pwned to check ADMIN_PASSWORD against known breaches.");

deleteOldSnapshots();
setInterval(deleteOldSnapshots, 60 * 60 * 1000);

const server = app.listen(config.port, config.host, () => {
  console.log(`VIGILANT server listening on http://${config.host}:${server.address().port}`);
  console.log(`Forwarding detection requests to ${config.inferenceServiceUrl}`);
});
