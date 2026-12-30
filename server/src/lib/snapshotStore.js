import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { config } from "../config.js";
import { statements } from "../db.js";

fs.mkdirSync(config.snapshotsDir, { recursive: true });

// The saved file's extension must match what is really inside it. The live camera always
// sends JPEG, but an uploaded image can be PNG/WebP/GIF; saving those as ".jpg" gives a file
// that browsers happen to display but that other apps (and "download") refuse to open.
// Returns null when the bytes are not one of those four formats.
export function detectImageExtension(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (buf.length >= 12 && buf.toString("latin1", 0, 4) === "RIFF" && buf.toString("latin1", 8, 12) === "WEBP") return "webp";
  if (buf.length >= 6 && buf.toString("latin1", 0, 3) === "GIF") return "gif";
  return null;
}

let usedBytes = 0;
for (const name of fs.readdirSync(config.snapshotsDir)) usedBytes += fs.statSync(path.join(config.snapshotsDir, name)).size;

// Returns the snapshot's URL path, or null when the storage quota is full.
export function saveSnapshot(buffer) {
  if (usedBytes + buffer.length > config.snapshotQuotaBytes) {
    console.warn("[snapshots] storage quota reached (SNAPSHOT_QUOTA_MB); this alert is logged without a picture");
    return null;
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filename = `alert_${stamp}_${crypto.randomUUID()}.${detectImageExtension(buffer)}`;
  fs.writeFileSync(path.join(config.snapshotsDir, filename), buffer);
  usedBytes += buffer.length;
  // Served by index.js at /snapshots/<filename>, to logged-in users only
  return `/snapshots/${filename}`;
}

// Deletes snapshots older than SNAPSHOT_RETENTION_DAYS. The alerts stay in the history,
// without a picture. A snapshot's age comes from the time in its name, because copying or
// restoring files changes their dates; files not named by saveSnapshot are left alone.
export function deleteOldSnapshots() {
  if (config.snapshotRetentionDays <= 0) return;
  const cutoff = Date.now() - config.snapshotRetentionDays * 24 * 60 * 60 * 1000;
  let deleted = 0;
  for (const name of fs.readdirSync(config.snapshotsDir)) {
    const m = name.match(/^alert_(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})-(\d{3})Z/);
    if (!m || !(Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`) < cutoff)) continue;
    const file = path.join(config.snapshotsDir, name);
    try {
      const { size } = fs.statSync(file);
      fs.unlinkSync(file);
      usedBytes -= size;
      deleted++;
    } catch (err) {
      console.warn(`[snapshots] could not delete ${name}: ${err.message}`); // retried next time
      continue;
    }
    statements.clearSnapshotPath.run(`/snapshots/${name}`);
  }
  if (deleted > 0) console.log(`[snapshots] deleted ${deleted} older than ${config.snapshotRetentionDays} days`);
}
