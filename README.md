# Yad2 Rental Scanner (Windows, native Python)

[![CI](https://github.com/RonenMars/yad2-scanner/actions/workflows/ci.yml/badge.svg)](https://github.com/RonenMars/yad2-scanner/actions/workflows/ci.yml)
![Python](https://img.shields.io/badge/python-3.11%2B-blue?logo=python&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Windows-0078D6?logo=windows&logoColor=white)
![Playwright](https://img.shields.io/badge/scraping-Playwright-2EAD33?logo=playwright&logoColor=white)
![Status](https://img.shields.io/badge/status-active-success)

Scrapes a [Yad2](https://www.yad2.co.il) rental search every 3 hours, alerts on
**new** matching listings via Telegram + Gmail, respects overnight quiet hours,
and sends a daily summary at 21:00 (Asia/Jerusalem).

**Search:** `realestate/rent/center-and-sharon?area=8` (no feature filtering in
the URL — see [Filtering](#filtering)).
**Required feature (default):** מרפסת — configurable in `filters.py`.

> ## ⚠️ Disclaimer
>
> This project is provided for **personal and educational use only**. It is not
> affiliated with, endorsed by, or connected to Yad2 in any way.
>
> Automated scraping may violate [Yad2's Terms of Service](https://www.yad2.co.il).
> **You are solely responsible** for how you use this software, including
> compliance with Yad2's terms, applicable copyright/database rights, and
> privacy laws (e.g. Israel's Privacy Protection Law, GDPR). Use a low request
> rate, do not redistribute or commercialize scraped data, and stop if asked to.
>
> The software is provided "as is", without warranty of any kind (see
> [LICENSE](LICENSE)). The author accepts no liability for any misuse or for
> consequences arising from its use.

---

## Entry points

There are three ways to scrape, sharing all the same stealth hardening, parsing,
feature extraction and video recording:

| Command | Strategy | Writes DB? | Notifications |
|---------|----------|:----------:|:-------------:|
| `scan.py --dry-run` | **two-stage** (`scraper.py`): collect all URLs, then open new details in parallel tabs | no | no |
| `scan.py --human` | **sequential walk** (`scraper_human.py`): into each listing → back → next → next page | no | no |
| `scan.py` / `--now` / `--morning` | two-stage, full pipeline | **yes** | yes |

`--dry-run` and `--human` are read-only — they print results and never touch the
DB. Use them to validate selectors, watch the recording, or experiment.

---

## Data flow (full run)

```
scan.py (CLI + gating)
  │  mode = --dry-run > --human > --summary > --morning > --now > (none)
  ▼
scraper.py  ── Stage 1: all list pages → listing_id + list fields (price, rooms,
  │                     sqm, floor, address, neighborhood, city, type, thumb)
  │           ── Stage 2: NEW listing_ids only → detail features
  ▼
filters.py  ── keep listings whose features include ALL of REQUIRED_FEATURES
  ▼
db.py       ── seen_listings (every id, to skip re-detailing) +
  │            listings (matched only; notified_at NULL = eligible) + summaries
  ▼
notifier.py ── flush all WHERE notified_at IS NULL → Telegram + Gmail → stamp now
summarizer.py ─ 21:00 daily summary (once/day)
```

### Two-stage scrape (`scraper.py`)
List pages give URLs and list-level fields. Features (מרפסת etc.) live only on
the **detail** page, so the filter depends on Stage 2. Detail pages are visited
**only for listing_ids not already seen**, to minimise request volume and block
risk.

### Sequential human walk (`scraper_human.py`)
Browses like a person, in **one tab** (so the recording is a single continuous
video): open results → click into listing 1 → scan → go back → listing 2 → … →
click *next page* → repeat → to the last page. Adds randomised waits and tiny,
human-sized scrolls. It does **not** use the new-only optimisation (it walks
every listing), so it's slower and is intended for demonstration / recording,
not the scheduled job.

---

## Filtering

The required-features set lives in `filters.py`:

```python
REQUIRED_FEATURES = ("מרפסת",)   # add/remove to taste
```

`filters.py` matches synonyms (e.g. מרפסת/מרפסות, חניה/חנייה/חניון,
אמבטיה/אמבט). To require more, add the token to `REQUIRED_FEATURES` (and, for a
brand-new feature, confirm the scraper actually emits it — see below).

### ⚠️ How features are sourced (Yad2 reality)
The scraper derives a canonical `features` array from wherever Yad2 actually
exposes each thing:

| Feature | Source |
|---------|--------|
| מרפסת   | amenities-grid `balcony-item` present (fallback: description) |
| חניה    | `parking-value` ≥ 1 / grid chip / description |
| אמבטיה  | **description text only** — Yad2 has *no structured bathtub field* |
| ממ"ד, מעלית, מיזוג, מחסן, … | amenities grid (present iff the `<li>` lacks `in-property-item_disabled`) |

Two gotchas worth knowing:
1. **The amenities grid encodes absence with a CSS class** — text/opacity are
   identical for present/absent; a feature counts only when its `<li>` lacks
   `in-property-item_disabled`.
2. **אמבטיה is description-only** — there is no structured field for it, so
   requiring it is strict (many listings won't match). That's why it's *not* in
   the default `REQUIRED_FEATURES`.

---

## Setup

```powershell
cd C:\Users\PC\Desktop\dev\yad2-scanner
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m patchright install chromium
copy .env.example .env   # then fill in .env
```

### tzdata is REQUIRED
Windows has no system zoneinfo database. `tzdata` is pinned in
`requirements.txt`; without it `ZoneInfo("Asia/Jerusalem")` raises
`ZoneInfoNotFoundError`.

### ffmpeg is required for mp4 video
Recording is on by default and converts to `.mp4` via **ffmpeg**. Install once:

```powershell
winget install -e --id Gyan.FFmpeg
```

The scraper auto-locates ffmpeg even when it isn't on `PATH` (e.g. under Task
Scheduler), by searching the winget install dir. Without ffmpeg the run still
works — it just leaves the raw `.webm` files unconverted.

### Google APIs (Gmail + Sheets)
Both share one OAuth client and one `token.json` (managed by `gauth.py`):
1. Google Cloud Console → create/select a project → **enable Gmail API** and
   (if using Sheets storage) **enable Google Sheets API**.
2. Create OAuth client credentials of type **Desktop app**, download the JSON,
   point `GMAIL_CREDENTIALS_JSON` at it.
3. Run `python scan.py --now` once interactively to consent (writes `token.json`,
   covering both gmail.send + spreadsheets scopes). If you enable Sheets *after*
   first consent, delete `token.json` and re-run to add the new scope.

---

## Anti-blocking / stealth

The scraper uses **patchright** (a stealth Playwright fork), not
`playwright-stealth`. Don't add `playwright-stealth` — it conflicts. Hardening,
shared by both scrapers:

- **patchright handles** `navigator.webdriver`, the CDP `Runtime.enable` leak
  (the main Playwright tell), and the automation infobar.
- **Real system Chrome** (`channel="chrome"`, then Edge, then bundled Chromium)
  — real fonts/codecs/GPU/TLS, far less fingerprintable than bundled Chromium.
- **Clean, current User-Agent** (`CHROME_UA`, Chrome/149). This matters because
  in **headless** mode real Chrome reports `HeadlessChrome/<v>` — a literal bot
  tell that PerimeterX/ShieldSquare blocks on. We override it with a clean UA
  matching the installed Chrome major version (bump `CHROME_UA` when Chrome
  updates).
- **Persistent context** (`.user-data/`) — a real on-disk profile, so cookies
  (including Cloudflare's `cf_clearance`) survive between runs: solve a challenge
  once, stay cleared for hours. Also remembers the cookie-consent dismissal.
- **No `--no-sandbox`** (unnecessary here and a mild automation signal).
- Human pacing: randomised delays, scrolling, real clicks; the human walk adds
  tiny wheel scrolls and an occasional hover.

### Headed mode (escalation lever)
Default is **headless** (required for the unattended Task Scheduler job). If
Yad2 starts challenging you, run **headed** — it removes the `Headless` token
entirely (UA *and* client hints) and gives a real GPU/compositor:

```powershell
$env:YAD2_HEADED=1
.\.venv\Scripts\python.exe scan.py --human
```

Headed needs an interactive desktop session, so keep the scheduled job headless
and use this on demand.

---

## Video recording

**On by default** — every run is captured to `videos/run-<timestamp>/` and
converted to `.mp4` (H.264, web-faststart). Playwright writes one file per page,
so the two-stage scraper produces several clips while the **human walk produces
one continuous video**.

| Env var | Effect |
|---------|--------|
| `YAD2_RECORD_VIDEO=0` | disable recording (also `off`/`none`/`false`) |
| `YAD2_RECORD_VIDEO=D:\dir` | record into a different base dir |
| `YAD2_VIDEO_KEEP=N` | keep the most recent N run folders (default 50) |

The retention cap matters: the scheduler runs every 3h, so without it the
`videos/` folder would grow without bound.

---

## Configuration (`.env`)

| Var | Purpose |
|-----|---------|
| `DATABASE_URL` | Neon Postgres connection string. Optional — leave blank to skip Neon. |
| `YAD2_SHEET_ID` | Google Sheets spreadsheet id. Optional — blank auto-creates one (id saved to `.sheet_id`, URL logged). |
| `YAD2_SHEETS_DISABLED` | Set `1` to turn the Sheets backend off entirely. |
| `TELEGRAM_BOT_TOKEN` | Bot token from @BotFather. |
| `TELEGRAM_CHAT_ID_1`, `TELEGRAM_CHAT_ID_2` | The two recipients. |
| `GMAIL_CREDENTIALS_JSON` | Path to OAuth *Desktop app* `credentials.json` (used for Gmail **and** Sheets). |
| `GMAIL_USER` | From/To address. |
| `YAD2_SEARCH_URL` | *(optional)* override the search URL. |

Runtime/behaviour env vars (all optional): `YAD2_HEADED`, `YAD2_RECORD_VIDEO`,
`YAD2_VIDEO_KEEP`, `YAD2_MAX_PAGES`, `YAD2_MAX_PER_PAGE` (the last two cap the
`--human` walk).

**Gmail first run** opens a browser for OAuth consent and writes `token.json`
(auto-refreshed, gitignored). Run `python scan.py --now` once interactively to
complete consent before scheduling unattended.

---

## Running

```powershell
.\.venv\Scripts\python.exe scan.py --dry-run   # two-stage scrape + print (no DB, no alerts)
.\.venv\Scripts\python.exe scan.py --human     # sequential human walk + print (no DB, no alerts)
.\.venv\Scripts\python.exe scan.py --now       # full run, ignore quiet hours/time gates
.\.venv\Scripts\python.exe scan.py --morning   # force-flush accumulated listings now
.\.venv\Scripts\python.exe scan.py --summary   # send today's summary only
.\.venv\Scripts\python.exe scan.py             # full run, honor quiet hours + gates
```

Cap the human walk for a quick test:

```powershell
$env:YAD2_MAX_PAGES=1; $env:YAD2_MAX_PER_PAGE=3
.\.venv\Scripts\python.exe scan.py --human
```

**Flag precedence** (highest first, apply one): `--dry-run` → `--human` →
`--summary` → `--morning` → `--now` → none.

### Quiet hours & notifications
- Quiet hours **22:00–08:30** (Asia/Jerusalem): scrape + save, suppress **all**
  notifications (including block alerts). Logs `quiet hours — saved, suppressed`.
- Eligibility is a single rule: **notify iff `notified_at IS NULL`**. The first
  non-quiet run flushes everything accumulated overnight (and missed runs while
  the PC was off — catch-up). That first post-quiet batch is titled
  `🌅 סיכום לילה`.
- `>5` eligible → one consolidated Telegram message + one HTML email.
  `≤5` → individual messages, throttled to ≤1/sec.

### Blocks
A CAPTCHA / 403 / challenge is an expected state, not a crash: logged, run
status `blocked`, wait 60s, retry once, then exit cleanly. Outside quiet hours,
one alert is sent: `סריקה נכשלה — יד2 חסם את הבקשה`.

---

## Windows Task Scheduler

Import `task.xml` (elevated PowerShell):

```powershell
schtasks /Create /TN "Yad2 Scanner" /XML "C:\Users\PC\Desktop\dev\yad2-scanner\task.xml" /RU "<USER>" /RP "<PASSWORD>"
```

- Triggers: every 3h (00,03,06,09,12,15,18,21) + a dedicated 08:30 trigger.
- `StartWhenAvailable` runs missed tasks on wake; `RestartOnFailure` PT10M ×3;
  `WakeToRun` wakes the PC for overnight scrapes.
- Runs **whether the user is logged on or not** (stores credentials) so the
  headless job runs unattended (avoids session-0 isolation issues). Keep the
  scheduled job **headless** (don't set `YAD2_HEADED`).

### Logging
`scan.log` is owned and rotated by Python's logging (5 MB × 3 backups).
The task additionally appends catastrophic/import-time stderr to
`scan.error.log`.

### Keep the PC awake (recommended)
```powershell
powercfg /change standby-timeout-ac 0
```
`WakeToRun` + `StartWhenAvailable` + the `notified_at IS NULL` flush together
guarantee nothing is missed across sleep/off gaps.

---

## Storage backends

Storage is a **fan-out** (`db.MultiStore`):

- **Writes** go to **every configured backend** — Neon (`DATABASE_URL`) *and*
  Google Sheets (`YAD2_SHEET_ID` / auto-created) — so they stay in sync.
- **Reads** come from the best available: **Neon** (real SQL) → else **Sheets**.
- **`listings_backup.json`** is the local fallback when no live backend is
  reachable; the next successful Neon run syncs it in.

Configure either, both, or neither (neither ⇒ JSON-only). The four tables below
exist as Postgres tables in Neon **and** as four tabs in the Google Sheet
(`listings` / `seen` / `daily_summaries` / `scan_state`), with the same columns.

**Google Sheets** is free and human-readable (open the sheet to eyeball/edit)
and reuses the Gmail OAuth — see [Setup → ffmpeg/Google](#setup). One-time:
enable the **Google Sheets API** in the same Cloud project, then re-consent
(delete `token.json`, run `scan.py --now`) so the shared token (`gauth.py`) gains
the spreadsheets scope.

## Storage schema

- **`listings`** — matched listings: `listing_id` (unique), address/neighborhood
  /city, price/rooms/sqm/floor/property_type, `features` (JSONB), urls,
  `date_found`, `notified_at` (NULL = eligible), `last_seen`,
  `price_history` (JSONB `[{date, price}]`).
- **`seen_listings`** — every `listing_id` ever seen (so Stage 2 only details
  new ones).
- **`daily_summaries`** — one row/day: counts, price stats, `price_trend_vs_7d`
  (NULL when <7 days of history → "אין מספיק נתונים עדיין"), `top_listings`,
  `price_drops`.
- **`scan_state`** — `last_run_at` / `last_run_quiet` for the post-quiet title.

`--dry-run` and `--human` never write to the DB.

---

## Troubleshooting

- **Blocked → PerimeterX/ShieldSquare CAPTCHA (`validate.perfdrive.com`)** — most
  often the `HeadlessChrome` UA token. Ensure `CHROME_UA` in `scraper.py` is set
  and matches your installed Chrome major version, delete `.user-data/` to drop a
  poisoned profile, and if it persists run headed (`YAD2_HEADED=1`).
- **0 matches every run** — expected if your `REQUIRED_FEATURES` includes a rare
  feature (e.g. אמבטיה, description-only). Relax it in `filters.py`.
- **`--human` shows 0 features for a listing** — the detail page raced ahead of
  its content; `_extract_detail` retries until the grid/more-details populate. If
  you still see it, increase its retries.
- **Selectors broke** — Yad2 ships frequent UI changes. The validated selectors
  and rationale are documented at the top of `scraper.py`; re-run `--dry-run` to
  see what Stage 1/2 extract.
- **`ZoneInfoNotFoundError`** — `pip install tzdata` (it's in requirements).
- **`ERR_NETWORK_ACCESS_DENIED`** — AV blocking the bundled Chromium; the scraper
  already prefers system Chrome. Ensure Chrome or Edge is installed.
- **Videos stay `.webm`** — ffmpeg not found; `winget install -e --id Gyan.FFmpeg`.
- **`videos/` growing** — lower `YAD2_VIDEO_KEEP`, or disable with
  `YAD2_RECORD_VIDEO=0`.
