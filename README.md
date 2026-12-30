<div align="center">

# 🛡️ VIGILANT

### _Restricted-Zone Surveillance & Automated Alert System_

[![Python](https://img.shields.io/badge/Python-FastAPI-3776AB?style=flat-square&logo=python&logoColor=white)](https://fastapi.tiangolo.com/)
[![YOLOv8](https://img.shields.io/badge/YOLOv8-Ultralytics-00599C?style=flat-square)](https://github.com/ultralytics/ultralytics)
[![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=flat-square&logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React_19-TypeScript-61DAFB?style=flat-square&logo=react&logoColor=black)](https://react.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white)](https://tailwindcss.com/)
[![SQLite](https://img.shields.io/badge/SQLite-better--sqlite3-003B57?style=flat-square&logo=sqlite&logoColor=white)](https://sqlite.org/)

<p align="center">
  <b>Point a webcam at an area, draw a custom polygon zone, inspect expressions, scan for weapons, monitor crowds, and instantly flag intruders with confidence scoring, dwell-time severity ratings, and automated snapshot captures.</b>
</p>

[How It Works](#-how-it-works) •
[Features](#-features) •
[Tech Stack](#-tech-stack) •
[Project Structure](#-project-structure) •
[Getting Started](#-getting-started) •
[Configuration](#-configuration-reference) •
[Weapon Detection](#-weapon-detection) •
[SMS Alerts](#-sms-alerts-textbeedev) •
[Auth Model](#-auth-model) •
[Known Limitations](#-known-limitations)

---

</div>

VIGILANT is a restricted-zone surveillance system for a campus (or any single-camera site). Point a webcam at an area, draw a zone on top of the video, and the system flags anyone who enters it — with a confidence score, a dwell-time based severity rating, and a saved snapshot of the moment it happened. Additionally, the system inspects expressions, scans for weapons, and monitors crowd formations for elevated threat awareness.

It's a three-service stack: a Python service that runs a custom-trained YOLOv8 person model (plus an optional weapon model), a Node/Express backend that owns the zone logic, alert history and SMS notifications, and a React frontend for the live view, alert log, and model stats. Serious alerts can also be texted to your phone through [textbee.dev](https://textbee.dev).

---

## 🔄 How it works

```
 browser (camera / upload)
        │  frame every ~1.2s
        ▼
 Node backend  ──────────────►  Python inference service (YOLOv8)
        │        bounding boxes for "person" (and "weapon", if that model is present)
        │
        ├─ checks box centers against the restricted zone polygon
        ├─ tracks how long someone has continuously been inside it
        ├─ scores severity from confidence × people-in-zone × dwell time
        ├─ counts everyone in view for crowd alerts, and watches for weapons
        └─ on a new alert (rate-limited by a cooldown): saves a snapshot,
           writes a row to SQLite, and (optionally) sends an SMS
```

> [!NOTE]
> The inference service does one job — take an image, return people. Everything about _what counts as an incident_ (the zone, dwell time, severity, alert history) lives in the Node backend, which is what the frontend actually talks to.

---

## ✨ Features

- 📹 **Live detection** — real webcam capture via `getUserMedia`, streamed to the backend and drawn back as bounding boxes + the zone outline on a canvas overlay. The camera view is un-mirrored, so moving right on screen means moving right in real life (a "flip camera" button switches it back if you prefer the mirror view).
- 📤 **Upload fallback** — no camera handy? Drop in a jpg/png for a single detection pass, or an mp4 to replay it through the same detection loop. Phone photos are rotated by their EXIF orientation before detection, so people are not missed in sideways images.
- 📐 **Interactive zone editor** — click to place points, drag to reposition, undo, reset to a rectangle, or save. Any polygon, not just a box.
- ⏱️ **Severity scoring** — a person passing through the edge of the zone scores low; one or two people in the zone are always low, and with three or more people, higher confidence and longer dwell push the rating up (low → medium → high).
- 🔫 **Weapon detection** — an optional second YOLOv8 model raises an always-HIGH `weapon` alert, confirmed over several frames and guarded against false alarms on blank or covered cameras. See [Weapon detection](#-weapon-detection).
- 👥 **Crowd alerts and dense counting** — a `crowd` alert fires when too many people are in view, and a tiled re-scan finds more people in packed scenes.
- 🎚️ **Live settings panel** — confidence, cooldown, crowd threshold and detection size are adjustable from the Live Feed tab while the system runs, with no restart.
- 📱 **SMS alerts** — HIGH alerts can be texted to up to several phones through textbee.dev, with an on/off switch, a test button and quota protection. See [SMS alerts](#-sms-alerts-textbeedev).
- 📜 **Alert history** — every flagged event is logged with a timestamp, type, confidence, detection count, dwell time, and a linked snapshot. Snapshots download with the right file extension (jpg, png, webp or gif, matching the real image) so they open in any viewer, and the whole history exports to CSV.
- 📊 **Model stats** — live alert breakdown plus the trained model's actual validation metrics.
- 🔑 **Single-admin auth** — a password-gated login is required for everything: the live feed, alerts, snapshots, stats and settings. Two-factor login is supported, and required in production.

---

## 🛠️ Tech stack

| Layer                 | Stack                                                       |
| :-------------------- | :---------------------------------------------------------- |
| **Inference service** | Python, FastAPI, Ultralytics YOLOv8, Pillow                 |
| **Backend**           | Node.js, Express, better-sqlite3, cookie sessions + bcrypt  |
| **Frontend**          | React 19, TypeScript, Vite, Tailwind CSS, React Three Fiber |
| **Notifications**     | textbee.dev SMS gateway (an Android phone sends the texts)  |

---

## 📂 Project structure

```text
inference-service/   FastAPI service wrapping the YOLOv8 models (main.py) and the
                     tiled dense-crowd pass (dense.py)
server/              Express API: zone logic, severity, alerts, live settings,
                     SMS notifications (src/lib/smsNotifier.js), SQLite
client/              React frontend (Live Feed, Alerts History, Model Stats,
                     settings panel)
```

---

## 🚀 Getting started

Run the three services in order — each one depends on the one before it.

### 1. Inference service

```bash
cd inference-service
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8001
```

The trained weights ship in the repo at `inference-service/models/best.pt` and load automatically. Confirm it's up:

```bash
curl http://localhost:8001/health
# { "status": "ok", "model_source": "custom", ... }
```

> [!TIP]
> If `best.pt` isn't present, the service falls back to a generic pretrained YOLOv8n so it still runs — useful for local dev without the real weights.

### 2. Backend

```bash
cd server
npm install
cp .env.example .env
```

Open `.env` and set:

- `ADMIN_PASSWORD` — the single admin password, 12 to 72 characters, e.g. from `openssl rand -base64 24`. The server does not start without it, or if it appears in known data breaches.
- `ADMIN_TOTP_SECRET` — two-factor login for your authenticator app. Create one with `npm run totp:new`. Optional in development, required when `NODE_ENV=production`.

Then start it:

```bash
npm start
curl http://localhost:4000/health
```

### 3. Frontend

```bash
cd client
npm install
npm run dev
```

Opens on `http://localhost:5173`. It talks to `http://localhost:4000` by default — copy `.env.example` to `.env` and set `VITE_API_BASE` if your backend runs elsewhere.

---

## ⚙️ Configuration reference

Backend (`server/.env`):

| Variable                 | Default                 | Purpose                                             |
| :----------------------- | :---------------------- | :-------------------------------------------------- |
| `PORT`                   | `4000`                  | Port the API listens on                             |
| `INFERENCE_SERVICE_URL`  | `http://localhost:8001` | Where to reach the Python service                   |
| `CONFIDENCE_THRESHOLD`   | `0.5`                   | Minimum detection confidence to keep                |
| `ALERT_COOLDOWN_SECONDS` | `10`                    | Minimum gap between logged alerts                   |
| `DWELL_GAP_SECONDS`      | `3`                     | Missed-frame tolerance before a dwell streak resets |
| `WEAPON_CONFIDENCE_THRESHOLD` | `0.5`              | Minimum confidence for a weapon detection           |
| `KNIFE_CONFIDENCE_THRESHOLD` | `0.05`             | Minimum confidence for a knife from the knife model |
| `WEAPON_COOLDOWN_SECONDS` | `5`                    | Minimum gap between logged weapon alerts            |
| `WEAPON_MIN_FRAMES`       | `2`                    | Frames a weapon must be seen in before alerting (`1` = off) |
| `WEAPON_WINDOW_FRAMES`    | `4`                    | ...out of this many most recent frames              |
| `CROWD_THRESHOLD`        | `4`                     | People in view that raise a crowd alert (live-adjustable) |
| `CROWD_CONFIDENCE`       | `0.35`                  | Confidence used when counting people for the crowd (live-adjustable) |
| `CROWD_MIN_CONSECUTIVE_FRAMES` | `2`               | Frames in a row the crowd must be seen before alerting |
| `INFERENCE_IMGSZ`        | `640`                   | Image size the models run at: 640, 960 or 1280 (live-adjustable) |
| `DENSE_COUNTING`         | `1`                     | `1` = tiled re-scan when a scene already has several people (live-adjustable) |
| `CORS_ORIGIN`            | `http://localhost:5173` | Allowed frontend origins, comma separated, exact match. No default in production |
| `ADMIN_PASSWORD`         | _(none)_                | Admin password, 12 to 72 characters. Required       |
| `ADMIN_TOTP_SECRET`      | _(none)_                | Two-factor secret. Required in production           |
| `HOST`                   | `127.0.0.1`             | Address the API listens on (`0.0.0.0` = all network interfaces) |
| `TRUST_PROXY`            | `0`                     | Number of reverse proxies in front of the API       |
| `INFERENCE_API_KEY`      | _(none)_                | Shared secret, needed when the inference service runs on another machine |
| `SNAPSHOT_QUOTA_MB`      | `2048`                  | Snapshots stop being saved at this size; alerts are still logged |
| `SNAPSHOT_RETENTION_DAYS` | `60`                    | Snapshots older than this are deleted; their alerts stay (`0` = keep forever) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | _(off)_ | Cloudflare Turnstile captcha on the login form |

The SMS variables (`TEXTBEE_API_KEY`, `SMS_RECIPIENTS` and friends) are listed in [SMS alerts](#-sms-alerts-textbeedev). The inference service has its own optional environment variables: `MODEL_PATH`, `WEAPON_MODEL_PATH`, `WEAPON_CLASS_NAMES`, `DENSE_TRIGGER`, `INFERENCE_API_KEY` and `WEAPON_MAX_FRAME_FRACTION` (see [Weapon detection](#-weapon-detection)).

## 🎚️ Live settings, crowd alerts and CSV export

- **Live settings.** The Live Feed tab has sliders for person, crowd-counting and weapon confidence, alert cooldown and crowd threshold, plus the detection size. Changes apply on the next frame and are saved in the database across restarts. The env values above are only the starting defaults.
- **Crowd alerts.** When `crowdThreshold` or more people are in view (anywhere in the frame, counted at the lower crowd confidence) for 2 frames in a row, a `crowd` alert is logged: MEDIUM at the threshold, HIGH at double. Weaker detections that only count towards the crowd are drawn faint.
- **Dense crowd counting.** Once a frame already has `DENSE_TRIGGER` people (default `8`), the service re-scans it in overlapping tiles, removes boxes cut by tile borders and oversized "group boxes", and merges the results. On a photo of about 50 people it found 14 instead of 10 (22 with the crowd slider at 0.2) and changed nothing on two normal-density photos. It cannot see people whose bodies are hidden (only heads visible) and those frames are slower; switch it off with the checkbox.
- **Faster capture.** Each frame is sent as soon as the previous result returns, instead of on a fixed 1.2 s timer.
- **CSV export.** The Alerts History tab's "export csv" button (`GET /api/alerts/export.csv`) exports every alert: id, timestamp, type, severity, confidence, detections, time in zone, snapshot path.
- **Snapshot downloads.** Snapshots download as `vigilant-alert-<id>.<ext>`, with the extension taken from the image's real format (first bytes), not assumed to be `.jpg`. If a jpg still will not open on Windows ("the application cannot be started"), the default photo app is broken, not the file; use "Open with" another viewer or a browser.
- **Un-mirrored camera.** Left and right match real life in both the preview and the frame sent for detection. The "flip camera" button in camera mode turns this off.

## 🔫 Weapon detection

A second, separately trained YOLOv8 model detects weapons. It is **optional**: put the weights at `inference-service/models/weapon_detection.pt` (or set `WEAPON_MODEL_PATH` / `WEAPON_MODEL_DOWNLOAD_URL`) to switch it on. Without it, only people are detected and the status bar shows "weapon detection off".

- The model has one `weapon` class (guns and knives merged). It is found by name, so class order doesn't matter; set `WEAPON_CLASS_NAMES` if yours is named differently.
- A weapon anywhere in the frame raises a `weapon` alert, always HIGH, with its own cooldown, after it appears in `WEAPON_MIN_FRAMES` of the last `WEAPON_WINDOW_FRAMES` frames (to cut one-frame false alarms without missing a moving knife that blurs out of single frames).
- **Close-up knives.** The weapon model learned from distant CCTV footage and misses knives held near a webcam. If `inference-service/models/yoloe-11s-seg-pf.pt` (YOLOE, from [ultralytics/assets](https://github.com/ultralytics/assets/releases/tag/v8.3.0), or `KNIFE_MODEL_PATH`) is present, its knife, dagger, machete and sword classes are used as well and reported as `weapon`. Checked on 53 pictures from this project: the knife was found in 5 of 7, and none of the other 46 were flagged. Only a knife touching a detected person counts, so door handles and the like are ignored. Expect misses when the knife is moving fast or badly lit, and it cannot tell a threat from someone cooking.
- **Blank-camera guard.** On a blank, white or covered camera the model tends to report one box covering almost the whole frame. Weapon boxes larger than `WEAPON_MAX_FRAME_FRACTION` of the frame (default `0.8`) are dropped; set it to `1` to turn the guard off.
- Person detections still drive the zone logic as before (`zone_intrusion` alerts). Alerts carry a `type` (`zone_intrusion`, `weapon` or `crowd`), and existing databases are upgraded on startup.
- Training script and dataset layout: see the separate `weapon_training` package.

> [!NOTE]
> Inference service accepts `MODEL_PATH` and `MODEL_DOWNLOAD_URL` if you'd rather fetch weights from a remote URL (e.g. a GitHub release) instead of committing them locally. The URL must be https, and `MODEL_SHA256` (or `WEAPON_MODEL_SHA256`) must hold the file's checksum, because a `.pt` file can run code when it is loaded.

---

## 📱 SMS alerts (textbee.dev)

VIGILANT can text you when an alert is raised, using [textbee.dev](https://textbee.dev). TextBee turns an **Android phone** (Android 7+, with the TextBee app signed in and online) into an SMS gateway, so messages go out from that phone's SIM. iPhones are not supported. It is off until you configure it.

1. Create a TextBee account, install the app on the Android phone and register the device.
2. Create an API key in the TextBee dashboard.
3. Add to `server/.env` (never commit it) and restart the backend:

```
TEXTBEE_API_KEY=your-key
SMS_RECIPIENTS=+919876543210,+919812345678
```

| Variable | Default | Meaning |
|---|---|---|
| `TEXTBEE_API_KEY` | _(off)_ | API key from the TextBee dashboard |
| `SMS_RECIPIENTS` | _(off)_ | Comma separated numbers in international format (`+` and country code) |
| `TEXTBEE_DEVICE_ID` | default device | Pick a specific phone if you registered several |
| `SMS_MIN_SEVERITY` | `HIGH` | Only alerts at or above this severity are texted (`LOW`, `MEDIUM`, `HIGH`) |
| `SMS_ALERT_TYPES` | `weapon,zone_intrusion,crowd` | Which alert types may send an SMS |
| `SMS_COOLDOWN_SECONDS` | `300` | At most one SMS per alert type in this window |
| `SMS_DAILY_LIMIT` | `40` | Maximum messages per day (each recipient counts as one); resets at midnight |

- **Mind the free plan:** 50 SMS a day and 300 a month, one per recipient. The severity filter, cooldown and daily cap exist so a noisy camera cannot use the quota in minutes. Weapon alerts are always HIGH, so the default sends those plus severe crowds and intrusions; set `SMS_MIN_SEVERITY=LOW` to text everything.
- Messages are one plain-text line, for example `VIGILANT HIGH alert: Weapon detected (72%) at 22:10.` They contain no image or link.
- SMS never slows detection: it is sent in the background and a failure (wrong key, phone offline, plan limit) only logs a warning on the server. The daily counter is kept in memory, so it restarts from zero when the backend restarts.
- In the Live Feed tab, the settings panel shows whether SMS is on and has an **SMS: on/off** switch and a **send test SMS** button (admin login needed). The switch turns automatic alert texts on or off without editing `.env`; it is remembered across restarts, and the test button still works while it is off.

---

## 🔐 Auth model

Kept deliberately minimal — this is a single-admin tool, not a multi-user system:

- **Everything needs a login** except `GET /health` and the login itself. A new route under `/api` is protected by default.
- `POST /api/auth/login` checks the password (and the 6-digit code, if two-factor is on) and sets an HttpOnly, SameSite=Strict cookie. The database stores only a hash of it. `POST /api/auth/logout` ends the session on the server.
- Sessions end after 7 days, or 30 minutes without activity. A running live feed counts as activity; a page left open does not. Changing `ADMIN_PASSWORD` signs everyone out.
- After 5 failed logins an address is locked out for a minute, doubling with each further failure up to an hour.
- Requests that change something must come from an origin in `CORS_ORIGIN`, so a script calling the API has to send that `Origin` header.

### Putting it on a server

- Set `NODE_ENV=production`. The server then insists on two-factor, https and an explicit https `CORS_ORIGIN`.
- Put a reverse proxy with TLS (Caddy, nginx) in front and set `TRUST_PROXY=1`. Limit request bodies to 6 MB there too, and redirect http to https.
- Serve the frontend and the API from the same site, e.g. `app.example.com` and `api.example.com`. The login cookie is not sent across different sites.
- `VITE_DEMO_MODE` only skips the login screen for frontend-only demos. It gives no access to a real backend.

### Backups and tests

- `npm run backup -- D:\backups` (in `server/`) copies the database and snapshots, even while the server runs. To restore, stop the server and copy them back, or point `DB_PATH` and `SNAPSHOTS_DIR` at the copy.
- `npm test` in `server/`, and `python -m unittest discover tests` in `inference-service/`. Neither touches real data or sends SMS.
- Every key and where it lives is listed in [KEYS.md](KEYS.md). When someone leaves, follow [OFFBOARDING.md](OFFBOARDING.md).

---

## ⚠️ Known limitations

- Dwell, crowd and weapon streak tracking keep in-memory state for a single camera stream, so run one live feed at a time.
- Snapshots are deleted after 60 days (`SNAPSHOT_RETENTION_DAYS`), so download any you need to keep. New ones stop being saved if the folder reaches `SNAPSHOT_QUOTA_MB`.
- Crowd counts are a lower bound in packed scenes: the person model was fine-tuned on everyday scenes, not crowds, and misses people whose bodies are hidden. Dense counting roughly doubles what it finds, but a photo of about 50 people still gave only 14 to 22. Accuracy on this project's own footage is not measured yet.
- Weapon accuracy depends on the weapon model's training data (a public CCTV dataset, one merged `weapon` class). It has only had a small check on this project's own pictures (see [Weapon detection](#-weapon-detection)), and the settings were tuned on those same pictures, so expect false positives and misses.
- SMS needs an Android phone online with the TextBee app; the free plan allows 50 texts a day and 300 a month, and an accepted message is not guaranteed to be delivered. The daily SMS counter resets when the backend restarts.
- Inference runs on the CPU unless a CUDA build of PyTorch is installed, so speed depends on the machine and detection size.
- The zone editor and upload flow are manually tested, with no automated browser tests in the repo yet.
- The frontend bundle is ~1.2MB (mostly three.js); it would want code-splitting before wider use.
