// Copies the database (safely, even while the server runs) and the snapshots to a new
// folder. Run: npm run backup -- <destination folder>
// Restore: stop the server, then point DB_PATH and SNAPSHOTS_DIR at the copy, or copy it back.
import fs from "node:fs";
import path from "node:path";
import "dotenv/config";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dbPath = process.env.DB_PATH || path.join(ROOT, "data", "vigilant.db");
const snapshotsDir = process.env.SNAPSHOTS_DIR || path.join(ROOT, "snapshots");
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dest = path.join(process.argv[2] || path.join(ROOT, "backups"), stamp);

fs.mkdirSync(dest, { recursive: true });
const source = new Database(dbPath, { readonly: true, fileMustExist: true });
await source.backup(path.join(dest, "vigilant.db"));
source.close();
fs.cpSync(snapshotsDir, path.join(dest, "snapshots"), { recursive: true });

const copy = new Database(path.join(dest, "vigilant.db"));
copy.exec("DELETE FROM sessions"); // a backup must not carry live logins
const [{ integrity_check: result }] = copy.pragma("integrity_check");
copy.close();
if (result !== "ok") {
  console.error(`Backup is damaged: ${result}`);
  process.exit(1);
}
console.log(`Backup written to ${dest}`);
