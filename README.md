# Yad2 Rental Scanner (Windows / macOS / Linux, native Python)

[![CI](https://github.com/RonenMars/yad2-scanner/actions/workflows/ci.yml/badge.svg)](https://github.com/RonenMars/yad2-scanner/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/python-3.11%2B-blue?logo=python&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-555?logo=python&logoColor=white)
![Playwright](https://img.shields.io/badge/scraping-Playwright-2EAD33?logo=playwright&logoColor=white)
![Status](https://img.shields.io/badge/status-active-success)

Scrapes a filtered [Yad2](https://www.yad2.co.il) rental search every 3 hours,
alerts on **new** matching listings via **Telegram + Gmail**, stores everything
in **Neon Postgres + Google Sheets** (dual-write), respects overnight quiet
hours, and sends a daily summary at 21:00 (Asia/Jerusalem). Headless, runs
unattended via Task Scheduler, with stealth hardening to avoid bot-blocking.

Each Telegram recipient can **mute / unmute** notifications and choose a
**personal schedule preset** directly in chat via the interactive bot menu.
A **REST API** (`api.py`) exposes these settings and handles the Telegram
webhook.

## Current search criteria (server-side, in the URL)

```
realestate/rent/center-and-sharon?area=8&price=5000-9000&rooms=4-5&balcony=1&shelter=1&warehouse=1
```

| Filter | Param | Meaning |
|--------|-------|---------|
| Area | `area=8` | Modiin & surroundings |
| Price | `price=5000-9000` | ₪5,000–₪9,000 |
| Rooms | `rooms=4-5` | 4–5 rooms |
| מרפסת (balcony) | `balcony=1` | required |
| ממ"ד (safe room) | `shelter=1` | required |
| מחסן (storage) | `warehouse=1` | required (`storage`/`storeroom` are **not** recognised by Yad2) |

Because the search filters server-side, **every returned listing already
matches** — so `REQUIRED_FEATURES` in `filters.py` is empty (no client-side
re-filtering, which avoids false negatives from a missed extraction). Change the
criteria by editing `DEFAULT_SEARCH_URL` in `scraper.py` (param names verified
against the live site).

---

## Entry points / commands

```powershell
# absolute paths work from any shell/cwd (the script resolves its own dir)
$PY  = "C:\Users\PC\Desktop\dev\yad2-scanner\.venv\Scripts\python.exe"
$APP = "C:\Users\PC\Desktop\dev\yad2-scanner\scan.py"

& $PY $APP --auth      # Google OAuth consent only -> writes token.json (no scrape/DB/alerts)
& $PY $APP --reset     # DANGER: wipe ALL data in Neon + Sheets (asks to confirm 3x)
& $PY $APP --dry-run   # two-stage scrape + print only (no DB, no alerts)
& $PY $APP --human     # sequential human-walk scrape + print (no DB, no alerts)
& $PY $APP --now       # FULL run, ignore quiet hours/time gates  (DB + alerts)
& $PY $APP --morning   # force-flush accumulated unnotified listings now
& $PY $APP --summary   # send today's daily summary only
& $PY $APP             # FULL run, honor quiet hours + gates (what the scheduler runs)
```

**Flag precedence** (highest first, one applies): `--reset` → `--auth` →
`--dry-run` → `--human` → `--summary` → `--morning` → `--now` → none.

| Mode | Strategy | DB | Alerts |
|------|----------|:--:|:------:|
| `--dry-run` | two-stage (`scraper.py`): collect all URLs, then open **new** details in parallel tabs | no | no |
| `--human` | sequential walk (`scraper_human.py`): into each listing → back → next → next page, one tab (one continuous video) | no | no |
| `--now` / `--morning` / normal | two-stage, full pipeline | **yes** | yes |

---

## Setup

**Windows (PowerShell):**
```powershell
cd C:\Users\PC\Desktop\dev\yad2-scanner
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m patchright install chromium
copy .env.example .env              # then fill in .env (see below)
winget install -e --id Gyan.FFmpeg  # for mp4 video conversion
```

**macOS / Linux (bash):**
```bash
cd ~/dev/yad2-scanner
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python -m patchright install chromium       # Linux: append --with-deps (installs OS libs)
cp .env.example .env                                   # then fill in .env (see below)
brew install ffmpeg                                    # macOS  (Linux: sudo apt install ffmpeg)
```

The venv python is the only path that differs between shells:
`.\.venv\Scripts\python.exe` on Windows, `.venv/bin/python` on macOS/Linux. The
app itself is OS-agnostic — it auto-detects the platform for the browser
User-Agent and for locating ffmpeg, and prefers real system Chrome, then Edge,
then patchright's bundled Chromium.

`tzdata` is **required on Windows** (no system zoneinfo DB) and harmless
elsewhere — it's pinned, so `ZoneInfo("Asia/Jerusalem")` resolves everywhere;
without it Windows raises `ZoneInfoNotFoundError`.

### Storage A — Neon Postgres
Either via the **web console** (most reliable) or `neonctl`:
- **Console:** console.neon.tech → New Project → **PG 18, region AWS Europe
  Central 1 (Frankfurt), Neon Auth OFF** → Connect → copy the
  `postgresql://…neon.tech/neondb?sslmode=require` string → paste into `.env`
  `DATABASE_URL=`.
- **CLI:** `npm i -g neonctl`, then `neonctl auth` (browser), then the helper
  that creates the project and writes `DATABASE_URL` — `pwsh -File ./setup_neon.ps1`
  on Windows, or `./setup_neon.sh` on macOS/Linux (needs `jq`). *(`neonctl` needs
  Node 20.19+/22.12+/≥23; Node 21 can hang — use the console if so.)*

### Storage B — Google Sheets (+ Gmail), one OAuth
Gmail (alerts) and Sheets (storage) **share one OAuth client + one `token.json`**
(managed by `gauth.py`, scopes `gmail.send` + `spreadsheets`).
1. Google Cloud Console → pick/create a project → **enable Gmail API and Google
   Sheets API** *in that project*.
2. **OAuth consent screen → Audience → Test users → add your Gmail** (the app
   stays in "testing", which allows up to 100 test users with no verification —
   `gmail.send` is restricted, so do **not** "Publish").
3. **Credentials → Create credentials → OAuth client ID → Desktop app →
   Download JSON** → save it as `credentials.json` at the project root (the path
   `GMAIL_CREDENTIALS_JSON` already points to). Its `project_id` must match the
   project where you added the test user.
4. `& $PY $APP --auth` → browser consent (**Advanced → Continue → Allow**) →
   writes `token.json`. Leave `YAD2_SHEET_ID` blank to auto-create the
   spreadsheet on first run (id saved to `.sheet_id`, URL logged). *If you enable
   Sheets after first consent, delete `token.json` and re-auth.*

### Notifications — Telegram
1. @BotFather → `/newbot` → copy the token → `.env` `TELEGRAM_BOT_TOKEN=`.
2. Message your bot once, then the **numeric** chat id (not username/phone) comes
   from `https://api.telegram.org/bot<TOKEN>/getUpdates` (`chat.id`) or
   **@userinfobot** → `.env` `TELEGRAM_CHAT_ID_1=`.
3. **Multiple recipients** — add `TELEGRAM_CHAT_ID_2=`, `TELEGRAM_CHAT_ID_3=`, etc.
   The scanner reads them sequentially and stops at the first missing number, so
   keep them contiguous (`_1`, `_2`, `_3`, …). Each recipient must have started a
   chat with the bot at least once or Telegram will reject the message.
4. **Error-only alerts** (`send_block_alert` — Yad2 blocked the scraper) go to
   `TELEGRAM_CHAT_ID_1` and `GMAIL_USER` only, regardless of how many recipients
   are configured.

### Notifications — Gmail (multiple recipients)
`GMAIL_USER` is the sender **and** the primary recipient. Add `GMAIL_USER_2=`,
`GMAIL_USER_3=`, etc. for additional addresses — they are added to the `To:` field
of every alert email. Error alerts (`send_block_alert`) go to `GMAIL_USER` only.

---

## `.env`

| Var | Purpose |
|-----|---------|
| `DATABASE_URL` | Neon connection string (blank = skip Neon) |
| `YAD2_SHEET_ID` | spreadsheet id (blank = auto-create, saved to `.sheet_id`) |
| `YAD2_SHEETS_DISABLED` | `1` to turn Sheets off |
| `GMAIL_CREDENTIALS_JSON` | path to the Desktop OAuth `credentials.json` (Gmail **and** Sheets) |
| `GMAIL_USER` | sender + primary recipient for email alerts |
| `GMAIL_USER_2`, `GMAIL_USER_3`, … | additional email recipients (added to `To:`; sequential, stop at first missing) |
| `TELEGRAM_BOT_TOKEN` | Telegram bot token from @BotFather |
| `TELEGRAM_CHAT_ID_1` | primary Telegram recipient (also the only one for error alerts) |
| `TELEGRAM_CHAT_ID_2`, `TELEGRAM_CHAT_ID_3`, … | additional Telegram recipients (sequential, stop at first missing) |
| `YAD2_SEARCH_URL` | *(optional)* override the search URL |
| `BOT_WEBHOOK_SECRET` | *(optional)* secret token validated in `X-Telegram-Bot-Api-Secret-Token` header (webhook mode) |
| `BOT_WEBHOOK_URL` | *(optional)* public base URL; used when registering a Telegram webhook |
| `BOT_POLLING` | `0` — set to `1` to start a polling thread inside `scan.py` (dev/testing only; run `bot.py` separately for continuous interactivity) |

Behaviour toggles (optional): `YAD2_HEADED=1` (visible browser),
`YAD2_RECORD_VIDEO=0` (disable recording) / `=D:\dir` (redirect),
`YAD2_VIDEO_KEEP=N` (prune to last N runs; default = keep all),
`YAD2_FETCH_PHONE=1` (attempt phone reveal — see below),
`YAD2_MAX_PAGES` / `YAD2_MAX_PER_PAGE` (cap the `--human` walk),
`YAD2_DETAIL_LIMIT=N` (cap new listings committed per run; useful for test drip — remove when done).

---

## Telegram bot menu

Each recipient can manage their own notification preferences directly in chat without touching the server.

### Install as a Windows service (recommended)

From an **elevated PowerShell 7**:

```powershell
.\reschedule-bot.ps1        # install + start immediately
.\reschedule-bot.ps1 -Stop  # kill any running instance first, then reinstall
```

The task starts `bot.py` on every system boot and restarts it within 1 minute on crash. To start it immediately without rebooting:

```powershell
schtasks /Run /TN "Yad2 Bot"
```

### Or run manually

```powershell
.\.venv\Scripts\python.exe bot.py
```

The bot uses long-polling (`getUpdates`) — no public URL required.

### Usage

Send `/start` to the bot **once** — this attaches a persistent "⚙️ הגדרות התראות" button to the bottom of the chat that stays there permanently. After that, tap the button (or send `/menu`) to open the settings panel:

```
⚙️ הגדרות התראות

מצב: 📢 פעיל
🕐 לוח זמנים: ברירת מחדל

[🔕 השתק התראות]  [🕐 לוח זמנים]
```

**🔕 השתק / 📢 הפעל** — toggle mute for this chat. When muted, the scanner skips this recipient entirely. Changes take effect on the next scan run.

**🕐 לוח זמנים** — choose a personal notification time window:

| Preset | Hours (Asia/Jerusalem) |
|--------|------------------------|
| תמיד | 24 / 7 — receive alerts immediately whenever found |
| שעות יום | 08:00–22:00 |
| שעות עבודה | 09:00–18:00 |
| ערב | 18:00–23:00 |
| ברירת מחדל | Respects the global 23:30–08:30 quiet-hours blackout (default) |

Settings are stored per `chat_id` in the `notification_settings` Postgres table and survive scanner restarts. The `default` preset defers to the global quiet-hours logic; the other presets add a personal restriction on top.

### Crash alerts

If `bot.py` exits unexpectedly, it sends a "⚠️ Yad2 Bot קרס" alert to `TELEGRAM_CHAT_ID_1` and `GMAIL_USER` only, then exits so Task Scheduler can restart it. A clean Ctrl-C sends no alert.

### Webhook mode (optional)

If you have a public URL, register a webhook instead of polling:

```bash
curl "https://api.telegram.org/bot<TOKEN>/setWebhook?url=<BOT_WEBHOOK_URL>/webhook/telegram&secret_token=<BOT_WEBHOOK_SECRET>"
```

Then start the API server (see below) — it handles incoming updates via `POST /webhook/telegram`.

---

## REST API

```powershell
.\.venv\Scripts\python.exe -m uvicorn api:app --host 0.0.0.0 --port 8000
```

Interactive docs at `http://localhost:8000/docs`.

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/health` | Liveness check |
| `GET` | `/api/settings` | List all recipients' notification settings |
| `GET` | `/api/settings/{chat_id}` | Get settings for one Telegram chat |
| `PUT` | `/api/settings/{chat_id}` | Update `muted` and/or `schedule_preset` |
| `POST` | `/webhook/telegram` | Telegram bot webhook (validated via `BOT_WEBHOOK_SECRET`) |

**PUT body example:**

```json
{ "muted": true, "schedule_preset": "evening" }
```

Valid `schedule_preset` values: `always`, `daytime`, `business`, `evening`, `default`.

Setting `BOT_POLLING=1` before starting the API server also starts the long-polling thread, so you can handle both webhook and polling in the same process.

---

## Storage architecture

`db.MultiStore` is a **fan-out**: **writes go to every configured backend (Neon
AND Google Sheets)** so they stay in sync; **reads** come from the best available
(**Neon** SQL first, else **Sheets**); `listings_backup.json` is the local
fallback when no live backend is reachable. Configure either, both, or neither
(neither ⇒ JSON-only). A run logs e.g. `storage: reader=neon writers=neon+sheets`.

Seven tables in Neon (four are also mirrored to Sheets tabs): `listings`, `seen`/`seen_listings`, `daily_summaries`, `scan_state`, and `notification_settings` (Neon-only — per-recipient bot preferences), plus two log tables: `app_log` (Python log records shipped by `NeonLogHandler` in `log_db.py`) and `audit_log` (structured business events — `listing.new`, `listing.removed`, `db.fallback`, etc., with a JSONL fallback at `logs/audit_log.jsonl` when the DB is unreachable). `notified_at IS NULL` is the single notification-eligibility rule — the first non-quiet run flushes everything accumulated overnight; nothing re-sends.

Use `logs.py` to query either log table from the terminal — see [Helper scripts](#helper-scripts).

### Columns on each listing
- Base: `listing_id, address, neighborhood, city, price, rooms, sqm, floor, property_type`.
- **`elevator`** — ✅ / ❌ (emoji), always shown.
- **`map_url`** — Google Maps link from the listing's embedded **coordinates**
  (`"lat"/"lon"`), falling back to a `street, city` Maps search URL (no API key).
- **`phone`** — opt-in (`YAD2_FETCH_PHONE=1`). Yad2's "הצגת מספר טלפון" reveal is
  **bot-protected and tends to hang**, so extraction is best-effort, hard-
  timeouted, and *usually empty* — off by default so it can't stall the run.
- `features` (JSONB/JSON) — the full amenity list.
- **Google Sheet only — a ✅/❌ comparison table:** one column per tracked feature
  (`מעלית, חניה, מיזוג, מרפסת, ממ"ד, מחסן, מרוהטת, משופצת, גישה לנכים`), so the
  `listings` tab reads as a side-by-side comparison. (Neon keeps the queryable
  `features` JSONB instead.) Edit the set in `filters.FEATURE_COLUMNS`.

---

## Logs & audit trail

Two Neon tables capture everything that happens at runtime:

| Table | What goes in | Fallback |
|-------|-------------|---------|
| `app_log` | Every Python `logging` record from the `yad2.*` logger hierarchy (INFO and above) | Records dropped silently on DB failure — `logs/scan.log` (rotating) is the local copy |
| `audit_log` | Structured business events (see below) | `logs/audit_log.jsonl` — one JSON object per line |

### `audit_log` event types

| Event type | Emitted when |
|------------|-------------|
| `scan.run` | A scan run starts (payload: mode, run\_id) |
| `listing.new` | A new listing is saved for the first time |
| `listing.removed` | A listing disappears from Yad2 results |
| `listing.reopened` | A previously-removed listing reappears |
| `listing.price_changed` | A listing's price changes |
| `notification.sent` | A notification is delivered (payload: channel, recipient) |
| `settings.scan_updated` | Global scan settings changed |
| `settings.notification_updated` | Per-recipient notification settings changed |
| `scraper.blocked` | PerimeterX / ShieldSquare block detected |
| `db.fallback` | Neon write failed; fallback backend used instead |

### How `NeonLogHandler` works

`log_db.py` attaches a `NeonLogHandler` to the `yad2` root logger at startup. Records are buffered in-memory and flushed to `app_log` in batches (threshold: 50 records) or on process exit. Flush failures are silent — the local rotating `logs/scan.log` always has a full copy.

### JSONL fallback

When Neon is unreachable, audit events are appended to `logs/audit_log.jsonl`. `logs.py --file` reads this file instead of the DB, so all filtering flags work offline.

### Runbook — common queries

```powershell
$PY = ".\.venv\Scripts\python.exe"

# Did the last scan run complete?
& $PY logs.py --table audit --event-type scan.run --limit 5

# What new listings appeared today?
& $PY logs.py --table audit --event-type listing.new --since 2026-06-15

# Was the scraper blocked?
& $PY logs.py --table audit --event-type scraper.blocked --limit 10

# Why did a notification not go out?
& $PY logs.py --table audit --event-type notification.sent --since 2026-06-14

# All ERRORs from a specific run (get run_id from a scan.run event first)
& $PY logs.py --level ERROR --run <run_id>

# DB was down — read the offline fallback instead
& $PY logs.py --table audit --file

# Pipe to jq for ad-hoc analysis
& $PY logs.py --json | jq 'select(.level == "ERROR")'
```

---

## Anti-blocking / stealth

Uses **patchright** (stealth Playwright fork) — do **not** add `playwright-stealth`
(conflicts).
- **patchright** hides `navigator.webdriver`, the CDP `Runtime.enable` leak, the
  automation infobar.
- **Real system Chrome** (`channel="chrome"` → Edge → bundled Chromium) — real
  fonts/codecs/GPU/TLS.
- **Clean UA** (`CHROME_UA`, Chrome/149): critical because headless Chrome's own
  UA contains `HeadlessChrome`, which **PerimeterX/ShieldSquare blocks** (seen
  live — the request got bounced to `validate.perfdrive.com`). Bump `CHROME_UA`
  to match your installed Chrome major version when it updates.
- **Persistent profile** (`.user-data/`): cookies incl. Cloudflare `cf_clearance`
  survive between runs; also remembers cookie-consent.
- **No `--no-sandbox`**; human pacing (randomised delays, scrolling, real clicks).
- **Headed escalation:** `YAD2_HEADED=1` removes the `Headless` token entirely
  (UA + client hints) — use on demand if Yad2 challenges; keep the scheduled job
  headless.

---

## Video recording

**On by default** — every run is captured to `videos/run-<timestamp>/`, converted
to `.mp4` (H.264) and named **`<date-time>_<index>_<length>`**
(e.g. `20260608-000347_03_1m54s.mp4`). Sessions are **preserved, never
overwritten** (no auto-prune unless `YAD2_VIDEO_KEEP` is set). The two-stage
scraper makes several clips/run; the human walk makes one continuous video.
ffmpeg/ffprobe are auto-located even off-PATH (winget shim). Disk grows over time
— clean `videos/` manually or set `YAD2_VIDEO_KEEP=N`.

---

## Scheduling (unattended, every 3h + 08:30 + 23:00)

Three preconfigured definitions, one per OS — all fire on the same cadence
(00,03,06,09,12,15,18,21 + dedicated 08:30 and 23:00 triggers). Set the
machine's timezone to **Asia/Jerusalem** so the triggers line up with the
app's internal quiet-hours logic.

**Windows — Task Scheduler (`task.xml`):** preconfigured (UserId `PC`, the venv
python, project paths, runs logged-on-or-not, `WakeToRun`, `StartWhenAvailable`,
`RestartOnFailure`). Use **`reschedule.ps1`** to install or reinstall — it
handles delete + import + credential prompt in one step:

```powershell
# From an elevated PowerShell 7 prompt:
.\reschedule.ps1              # plain .env (task.xml)
.\reschedule.ps1 -Mode op     # 1Password secrets (task.op.xml)
.\reschedule.ps1 -Mode test   # 15-min test cycle (task.test.xml)

# Override schedule with a compact duration (repeats every N from midnight):
.\reschedule.ps1 -Mode op -Every "3h"
.\reschedule.ps1 -Mode op -Every "1h 30m"
.\reschedule.ps1 -Mode op -Every "90m"

# Override schedule with explicit cron expressions (semicolon-separated):
.\reschedule.ps1 -Cron "0 0,3,6,9,12,15,18,21 * * *;30 8 * * *;0 23 * * *"

# -Stop: kill any currently running instance before reinstalling:
.\reschedule.ps1 -Mode op -Stop

# -NoImmediateRun: prevent the instant catch-up run that StartWhenAvailable
# triggers when the task boundary is in the past (i.e. always, since it's 2026-01-01):
.\reschedule.ps1 -Mode op -Stop -NoImmediateRun

# Full reset + production reschedule in one command:
.\reset-and-reschedule.ps1 -Mode op -Stop -NoImmediateRun -Every "3h"

schtasks /Query /TN "Yad2 Scanner"
schtasks /Run   /TN "Yad2 Scanner"   # smoke-test once; check scan.log + Telegram
```

**macOS — launchd (`com.yad2.scanner.plist`):** edit the four absolute paths in
the file, then:

```bash
cp com.yad2.scanner.plist ~/Library/LaunchAgents/
launchctl load  ~/Library/LaunchAgents/com.yad2.scanner.plist   # enable
launchctl start com.yad2.scanner                                # smoke-test now
```

launchd runs any trigger missed while the Mac slept on wake (≈ `StartWhenAvailable`).
A LaunchAgent runs only while you're logged in — for an always-on headless Mac,
enable automatic login or promote it to a `/Library/LaunchDaemons` daemon.

**Linux — cron (`crontab.example`):** edit the paths, then `crontab crontab.example`
(or paste the three job lines into `crontab -e`). Plain cron does **not** catch up
runs missed while the box was off — for that, use a **systemd timer** with
`Persistent=true` (add `WakeSystem=true` to wake the machine), the true
equivalent of the Windows `StartWhenAvailable` + `WakeToRun`.

Quiet hours **23:30–08:30** (Asia/Jerusalem): it scrapes + saves but suppresses
all notifications; the first non-quiet run flushes the accumulated batch (titled
🌅 סיכום לילה). `>5` new → one consolidated Telegram + one HTML email; `≤5` →
individual messages. Logs to `scan.log` (rotating 5 MB ×3); import-time stderr to
`scan.error.log`. Recommended: keep the machine from sleeping (Windows
`powercfg /change standby-timeout-ac 0`; macOS `caffeinate` / Energy Saver;
Linux disable suspend) — or let the scheduler's wake/catch-up handle it.

---

## Helper scripts

- **`logs.py`** — terminal log viewer for `app_log` and `audit_log`. Queries Neon
  directly; falls back to local JSONL files when the DB is unavailable.

  ```powershell
  $PY = ".\.venv\Scripts\python.exe"
  & $PY logs.py                              # last 50 app_log rows (newest at bottom)
  & $PY logs.py --table audit               # switch to audit_log
  & $PY logs.py --level ERROR               # filter by level
  & $PY logs.py --run d83bab42             # filter by run_id
  & $PY logs.py --logger yad2.scraper      # filter by logger prefix
  & $PY logs.py --event-type listing.new   # audit: filter by event_type
  & $PY logs.py --since 2026-06-14        # rows at or after date
  & $PY logs.py --limit 200               # row cap (max 500)
  & $PY logs.py --json                    # NDJSON output — pipe to jq / lnav / Seq
  & $PY logs.py --file                    # read logs/scan.log / audit_log.jsonl
  ```

  Pass `--json` to feed into external tools (e.g. `lnav` on macOS or **Seq** on
  Windows). A "Logs" page at `/logs` in the Next.js web app provides
  the same filtering with a browser UI.

- **`setup_neon.ps1`** / **`setup_neon.sh`** — create/reuse the Neon project via
  `neonctl` and write `DATABASE_URL` into `.env`. Run from your own session:
  `pwsh -File ./setup_neon.ps1` (Windows) or `./setup_neon.sh` (macOS/Linux,
  needs `jq`).
- **Wipe all data** — `scan.py --reset` (interactive: asks to confirm **three
  times**, each differently, before dropping Neon tables + clearing the Sheet),
  or the non-interactive `python reset_stores.py --yes` for scripts.

---

## Secret hardening with 1Password (`op run`)

Secrets are kept out of plaintext by resolving them from 1Password at runtime via
the `op` CLI (requires a **1Password Business/Teams** plan — Service Accounts
aren't on Individual/Families plans).

**One-time setup:**
1. **Service account** — Developer → Directory → *Access Tokens* → **Service
   Account** → name `yad2-scanner`, grant it **Read** on a vault `yad2-scanner`.
   Copy the `ops_…` token (shown once; a copy is kept in a `ServiceAccountTokens`
   vault item).
2. **Secrets item** — in vault `yad2-scanner`, item **`secrets`** with fields:
   - `database_url`, `telegram_token`
   - `telegram_chat_id_1`, `telegram_chat_id_2`, … (add `_3`, `_4`, … for more recipients)
   - `email_1`, `email_2`, … (add `_3`, `_4`, … for more recipients; `email_1` is also the sender)
3. **Token env var** — Windows `setx OP_SERVICE_ACCOUNT_TOKEN "ops_..."`
   (per-user; the scheduled task inherits it); macOS/Linux export it from your
   shell profile (`~/.zprofile` / `~/.bashrc`) or, for launchd/cron, source it in
   the job (cron lines run with a bare env, so set it explicitly there).

**How it runs:** [`.env.op`](.env.op) holds `op://yad2-scanner/secrets/<field>`
references (+ non-secret config). Launch with:

```powershell
op run --env-file=.env.op -- .\.venv\Scripts\python.exe scan.py   # Windows
```
```bash
op run --env-file=.env.op -- .venv/bin/python scan.py             # macOS / Linux
```

`op run` injects the resolved secrets into the process env (the app reads them
unchanged; it also masks them in output). The scheduled task uses
**`task.op.xml`** (same triggers as `task.xml`, but the action is `op run …`):

```powershell
schtasks /Delete /TN "Yad2 Scanner" /F
schtasks /Create /TN "Yad2 Scanner" /XML "C:\Users\PC\Desktop\dev\yad2-scanner\task.op.xml" /RU PC /RP "*"
```

Verify resolution any time:

```powershell
op run --env-file=.env.op -- .\.venv\Scripts\python.exe -c "import os;print(bool(os.environ.get('DATABASE_URL')))"
```

Once the `op run` task is confirmed working (incl. a logged-off scheduled run),
the plaintext `.env` can be deleted — secrets then come only from 1Password.
`.env.op` is gitignored (it has no secrets, only `op://` pointers + your email/path).

---

## File map

| File | Role |
|------|------|
| `scan.py` | CLI, gating, orchestration (`--auth/--dry-run/--human/--now/--morning/--summary`) |
| `scraper.py` | two-stage scraper, stealth launch, detail extraction (features, coords→map_url, opt-in phone), video convert/naming |
| `scraper_human.py` | sequential human-walk scraper (one-tab continuous video) |
| `filters.py` | feature matching, elevator/feature ✅/❌ flags, map-URL builder |
| `db.py` | `Store` (Neon + JSON fallback) + `MultiStore`/`get_store` fan-out; includes `notification_settings` CRUD and `app_log`/`audit_log` read/write methods |
| `audit.py` | Structured audit-event helper — `log_event(store, event_type, payload)` writes to `audit_log`; defines all `EVENT_TYPE` constants (`scan.run`, `listing.new`, `scraper.blocked`, etc.) |
| `log_db.py` | `NeonLogHandler` — batches Python `logging` records and ships them to `app_log`; `add_neon_log_handler()` attaches it to the `yad2` root logger |
| `logs.py` | terminal viewer for `app_log` and `audit_log`; filters by level/run_id/logger/event_type/date; `--json` emits NDJSON for piping to jq/lnav/Seq; `--file` reads local JSONL fallback |
| `sheets_store.py` | Google Sheets backend (4 tabs, ✅/❌ comparison columns) |
| `gauth.py` | unified Google OAuth (one token for Gmail + Sheets) |
| `notifier.py` | Telegram + Gmail delivery, message formatting; per-recipient mute + schedule gate |
| `summarizer.py` | 21:00 daily summary |
| `bot_utils.py` | Schedule preset constants (`VALID_PRESETS`, `PRESET_LABELS`) and `is_in_window()` — shared by `bot.py` and `notifier.py` |
| `bot.py` | Telegram bot — long-polling loop, `/menu` + `/start` handling, persistent reply keyboard, inline keyboard (mute toggle + schedule picker), crash alert |
| `api.py` | FastAPI server — REST settings API + Telegram webhook endpoint |
| `task.xml` / `task.op.xml` | Windows Task Scheduler definition for the scanner (+ `op run` variant) |
| `task.bot.xml` | Windows Task Scheduler definition for `bot.py` (boot-triggered, auto-restart on crash) |
| `reschedule-bot.ps1` | Install / reinstall the Yad2 Bot task; `-Stop` kills any running instance first |
| `reschedule.ps1` | Reinstall the Windows task; `-Mode` selects XML; `-Every "3h"` / `-Cron "…"` override triggers; `-Stop` kills any running instance first; `-NoImmediateRun` suppresses the instant StartWhenAvailable catch-up run |
| `reset-and-reschedule.ps1` | Reset Neon + Sheets DB then delegate to `reschedule.ps1`; accepts all the same flags (`-Mode`, `-Every`, `-Cron`, `-Stop`, `-NoImmediateRun`) |
| `com.yad2.scanner.plist` | macOS launchd agent (every 3h + 08:30 + 23:00) |
| `crontab.example` | Linux cron schedule (every 3h + 08:30 + 23:00) |
| `setup_neon.ps1` / `setup_neon.sh` | create/reuse the Neon project, write `DATABASE_URL` |

---

## Troubleshooting

- **Blocked → PerimeterX/ShieldSquare (`validate.perfdrive.com`)** — usually the
  `HeadlessChrome` UA; ensure `CHROME_MAJOR` in `scraper.py` matches your Chrome
  major version (the platform token is auto-set from the host OS), delete
  `.user-data/` to drop a poisoned profile, try `YAD2_HEADED=1`.
- **Google `Error 403: access_denied`** — your Gmail isn't a **test user** on the
  consent screen, or `credentials.json` is from a **different project**. Add the
  test user in the same project as the credentials, then re-`--auth`.
- **`neonctl` hangs** — Node 21; use the Neon web console, or install Node 22 LTS.
- **0 results** — search filters too tight; loosen `DEFAULT_SEARCH_URL`.
- **Phone column empty** — expected; the reveal is bot-protected.
- **Videos stay `.webm` / show `0s`** — ffmpeg/ffprobe missing; install it
  (Windows `winget install -e --id Gyan.FFmpeg`, macOS `brew install ffmpeg`,
  Linux `sudo apt install ffmpeg`). It's auto-located on PATH and in the common
  per-OS install dirs.
- **`ZoneInfoNotFoundError`** (Windows) — `pip install tzdata` (already pinned in
  `requirements.txt`; mac/linux use the system zoneinfo DB).
- **Selectors broke** — Yad2 ships UI changes; validated selectors + rationale are
  at the top of `scraper.py`; run `--dry-run` to see what Stage 1/2 extract.
