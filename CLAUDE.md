# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Yad2 (Israeli real-estate site) rental scanner: scrapes a filtered search every 3 hours via Playwright (patchright), alerts on new listings via Telegram + Gmail, dual-writes to Neon Postgres + Google Sheets, and respects quiet hours (23:30–08:30 Asia/Jerusalem). **This machine is the production host** — `scan.py` and `bot.py` run here via Windows Task Scheduler ("Yad2 Scanner" and "Yad2 Bot" tasks), so edits to the Python files go live on the next scheduled run.

The README.md is comprehensive and current — consult it for setup, `.env` vars, scheduling, 1Password (`op run`) secret handling, and troubleshooting. Keep it updated when behavior changes.

## Commands

The project uses a venv; always invoke Python as `.\.venv\Scripts\python.exe` (Windows) — never bare `python`.

```powershell
$PY = ".\.venv\Scripts\python.exe"
& $PY scan.py --dry-run   # scrape + print only — no DB, no alerts (safe test)
& $PY scan.py --human     # sequential human-walk scrape, print only
& $PY scan.py --now       # FULL run: DB writes + real alerts, ignores quiet hours
& $PY scan.py             # full run honoring quiet hours (what the scheduler runs)
& $PY scan.py --reset     # DANGER: wipes ALL Neon + Sheets data (3x confirm)
& $PY bot.py              # Telegram bot, long-polling
& $PY -m uvicorn api:app --port 8000   # REST API + Telegram webhook
& $PY logs.py             # view app_log / audit_log (default: last 50 app_log rows)
& $PY logs.py --table audit --limit 100   # audit_log
& $PY logs.py --level ERROR --since 2026-06-14  # filter flags
& $PY logs.py --json | jq .            # NDJSON out — pipe to jq / lnav / Seq
& $PY logs.py --file                   # read local JSONL fallback (no DB needed)
```

Flag precedence (one applies): `--reset` → `--auth` → `--dry-run` → `--human` → `--summary` → `--morning` → `--now` → none.

**There is no test suite.** Python CI only byte-compiles (`python -m compileall -q .`); run that locally to catch syntax errors. Use `--dry-run` to validate scraper changes end-to-end without side effects.

Task Scheduler reinstall (elevated PowerShell 7): `.\reschedule.ps1` (scanner; `-Mode op|test`, `-Every "3h"`, `-Cron "…"`, `-Stop`, `-NoImmediateRun`), `.\reschedule-bot.ps1` (bot), `.\reset-and-reschedule.ps1` (DB reset + reschedule).

## Architecture

Pipeline (a full run): `scan.py` (CLI, quiet-hour/time gating, orchestration) → `scraper.py` (two-stage scrape: collect all listing URLs, then open only *new* details in parallel tabs) → `filters.py` (feature flags, map URL) → `db.py` storage → `notifier.py` (Telegram + Gmail) → `summarizer.py` (21:00 daily summary).

**Storage fan-out** (`db.py`): `get_store()` returns a `MultiStore` — writes go to *every* configured backend (Neon AND Sheets via `sheets_store.py`) to stay in sync; reads come from the best one (Neon first, else Sheets); `listings_backup.json` is the offline fallback. Tables: `listings`, `seen`, `daily_summaries`, `scan_state`, `notification_settings` (Neon-only), plus two log tables: `app_log` (Python log records via `NeonLogHandler` in `log_db.py`) and `audit_log` (structured business events via `audit.py`: `listing.new`, `listing.removed`, `scraper.blocked`, etc., with JSONL fallback at `logs/audit_log.jsonl` when DB is unavailable).

**Notification eligibility is a single rule:** `notified_at IS NULL`. Quiet-hour runs scrape + save but don't notify; the first non-quiet run flushes the accumulated batch. Nothing ever re-sends.

**Bot/API/notifier share state through the DB:** `bot.py` (long-polling, inline menus) and `api.py` (FastAPI: REST settings + Telegram webhook) both write per-recipient mute/schedule prefs to `notification_settings`; `notifier.py` reads them to gate delivery. Shared preset constants and `is_in_window()` live in `bot_utils.py` — change presets there, not in bot.py/notifier.py separately.

**Google auth** (`gauth.py`): Gmail (send) and Sheets share ONE OAuth client and one `token.json`. `credentials.json`, `token.json`, and `.env` at the root contain live secrets — never commit or print them.

## Scraping / stealth constraints

- Uses **patchright** (stealth Playwright fork). Do **not** add `playwright-stealth` — it conflicts.
- `CHROME_MAJOR`/`CHROME_UA` in `scraper.py` must match the installed Chrome major version; a stale `HeadlessChrome` UA gets blocked by PerimeterX (`validate.perfdrive.com`).
- `.user-data/` is a persistent browser profile (Cloudflare cookies, consent). Deleting it is the fix for a poisoned profile.
- Validated CSS selectors + rationale are documented at the top of `scraper.py` — read them before touching extraction; verify with `--dry-run`.
- Every run records video to `videos/` (mp4 via ffmpeg).

## nextjs-web-app/

A separate **read-only** Next.js 16 dashboard over the same Neon DB, deployed to Vercel. It has its own CLAUDE.md/AGENTS.md and README — read those when working there. Key rules: the scraper owns all writes; `src/db/schema.ts` is generated by `npm run db:pull` (never hand-edit, never run migrations); Next.js 16 APIs may differ from training data — check `node_modules/next/dist/docs/`. CI for it runs `npm run lint`, `npm run typecheck`, `npm run build` (in `nextjs-web-app/`).

## Conventions

- User-facing strings (Telegram messages, bot menus, email) are Hebrew; code/comments/logs are English.
- All time logic uses `ZoneInfo("Asia/Jerusalem")`; `tzdata` is required on Windows.
- Dependencies in `requirements.txt` are pinned exactly.
