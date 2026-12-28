import express from "express";
import multer from "multer";
import cors from "cors";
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

const app = express();

app.use(cors({ origin: config.corsOrigins, credentials: true }));
app.use(requireAllowedOrigin);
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

const server = app.listen(config.port, () => {
  console.log(`VIGILANT server listening on http://localhost:${server.address().port}`);
  console.log(`Forwarding detection requests to ${config.inferenceServiceUrl}`);
});
