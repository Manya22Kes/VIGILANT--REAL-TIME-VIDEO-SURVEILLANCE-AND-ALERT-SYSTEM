import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ORIGIN = "http://localhost:5173";
export const PASSWORD = "correct-horse-test-only";

// Smallest useful image: real JPEG magic bytes plus padding.
export const jpeg = (size = 64) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(size - 4)]);

export async function stub(handler) {
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => handler(req, res, Buffer.concat(chunks).toString("latin1")));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}

// Runs the real server with a temporary database. No .env is read and SMS is off, so a
// test can never touch real data, send a text or use a real key.
export async function startServer(env = {}, dir = fs.mkdtempSync(path.join(os.tmpdir(), "vigilant-test-"))) {
  const person = { label: "person", confidence: 0.9, bbox: [40, 40, 60, 60] };
  const inference = await stub((req, res) => {
    res.setHeader("content-type", "application/json");
    res.end(
      JSON.stringify(
        req.url.startsWith("/health")
          ? { model_source: "custom", weapon_model: "loaded" }
          : { detections: [person, ...inference.weapons], image_width: 100, image_height: 100 },
      ),
    );
  });
  inference.weapons = []; // a test can put weapon detections in here
  const hibp = await stub((req, res) => res.end("0000000000000000000000000000000000A:1"));
  const child = spawn(process.execPath, ["src/index.js"], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      DOTENV_CONFIG_PATH: path.join(dir, "no.env"),
      PORT: "0",
      INFERENCE_SERVICE_URL: inference.url,
      HIBP_URL: hibp.url,
      DB_PATH: path.join(dir, "data", "test.db"),
      SNAPSHOTS_DIR: path.join(dir, "snapshots"),
      ADMIN_PASSWORD: PASSWORD,
      ...env,
    },
  });
  let log = "";
  const exited = new Promise((r) => child.on("exit", r));
  const base = await new Promise((resolve) => {
    const onData = (d) => {
      log += d;
      const m = log.match(/listening on (http:\/\/[^\s]+)/);
      if (m) resolve(m[1]);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    exited.then(() => resolve(null));
  });

  const request = (url, { method = "GET", cookie, origin = ORIGIN, json, headers = {}, ...rest } = {}) =>
    fetch(base + url, {
      method,
      redirect: "manual",
      headers: {
        ...(origin ? { origin } : {}),
        ...(cookie ? { cookie } : {}),
        ...(json !== undefined ? { "content-type": "application/json" } : {}),
        ...headers,
      },
      ...(json !== undefined ? { body: JSON.stringify(json) } : {}),
      ...rest,
    });

  return {
    base,
    dir,
    request,
    log: () => log,
    exitCode: () => child.exitCode,
    showWeapons: (weapons) => (inference.weapons = weapons),
    login: async (extra = {}) => {
      const res = await request("/api/auth/login", { method: "POST", json: { password: PASSWORD, ...extra } });
      return { res, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
    },
    upload: (cookie, buffer, type = "image/jpeg", name = "frame.jpg") => {
      const body = new FormData();
      body.append("frame", new Blob([buffer], { type }), name);
      return request("/api/detect-frame", { method: "POST", cookie, body });
    },
    stop: async () => {
      child.kill();
      await exited;
      inference.close();
      hibp.close();
    },
  };
}
