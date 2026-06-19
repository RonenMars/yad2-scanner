"""
scan.py — CLI entry, orchestration, and time/quiet-hour gating.

CLI flag precedence (highest first; apply ONE, ignore the rest):
  --reset   : DANGER — wipe ALL data in Neon + Google Sheets (asks 3x first).
  --auth    : run Google OAuth consent only; writes token.json.
  --dry-run : scrape + print only; no DB writes, no notifications.
  --human   : human-style sequential walk (into each listing -> back -> next ->
              next page) via scraper_human.py; print only, no DB. Honors
              YAD2_MAX_PAGES / YAD2_MAX_PER_PAGE caps.
  --summary : send today's summary only; no scraping, no listing alerts.
  --morning : force-flush all notified_at IS NULL listings as ONE batch now,
              ignoring quiet hours; no daily summary.
  --now     : full run; ignore quiet hours and all time gates.
  (none)    : full run; honor quiet hours and time gates.

Quiet hours: 23:30–08:30 Asia/Jerusalem. During quiet hours we scrape + save
but suppress ALL notifications (including block alerts). The first non-quiet
run then flushes everything accumulated via the notified_at IS NULL rule.
"""

from __future__ import annotations

import argparse
import json
import logging
import logging.handlers
import os
import sys
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from pythonjsonlogger import jsonlogger
try:
    import seqlog
    _SEQLOG_AVAILABLE = True
except ImportError:
    _SEQLOG_AVAILABLE = False

from dotenv import load_dotenv

from scraper import run_scrape, DEFAULT_SEARCH_URL, build_search_url, SCAN_SETTINGS_DEFAULTS
import filters

TZ = ZoneInfo("Asia/Jerusalem")
PROJECT_DIR = Path(__file__).resolve().parent
LOGS_DIR = PROJECT_DIR / "logs"
LOGS_DIR.mkdir(exist_ok=True)
LOG_PATH = LOGS_DIR / "scan.log"

log = logging.getLogger("yad2")


def _install_excepthook() -> None:
    """Route uncaught exceptions through the yad2 logger so they land in app_log."""
    _orig = sys.excepthook

    def _hook(exc_type, exc_value, exc_tb):
        if issubclass(exc_type, KeyboardInterrupt):
            _orig(exc_type, exc_value, exc_tb)
            return
        log.critical("uncaught exception", exc_info=(exc_type, exc_value, exc_tb))
        # Flush NeonLogHandler so the record reaches Neon before the process exits.
        for h in logging.getLogger("yad2").handlers:
            try:
                h.close()
            except Exception:  # noqa: BLE001
                pass
        _orig(exc_type, exc_value, exc_tb)

    sys.excepthook = _hook


_install_excepthook()


def _flush_and_close(store) -> None:
    """Flush NeonLogHandler buffer to Neon, then close the store connection."""
    from log_db import NeonLogHandler
    root = logging.getLogger("yad2")
    for h in list(root.handlers):
        if isinstance(h, NeonLogHandler):
            h.close()
            root.removeHandler(h)
    store.close()


# --------------------------------------------------------------------------- #
# Logging
# --------------------------------------------------------------------------- #
class _RunContext(logging.Filter):
    """Injects run_id and app name into every log record."""
    def __init__(self):
        super().__init__()
        self.run_id = str(uuid.uuid4())[:8]

    def filter(self, record):
        record.run_id = self.run_id
        record.app = "yad2-scanner"
        return True


def setup_logging() -> None:
    json_fmt = jsonlogger.JsonFormatter(
        fmt="%(timestamp)s %(levelname)s %(name)s %(message)s %(run_id)s %(app)s",
        rename_fields={"levelname": "level", "name": "logger"},
        timestamp=True,
    )
    plain_fmt = logging.Formatter(
        "%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )

    # Daily-rotating file handler — keeps 6 days of history (144 h).
    # Files are named scan.log.YYYY-MM-DD after rotation.
    # File handler captures DEBUG and above so post-mortem analysis has full detail.
    fh = logging.handlers.TimedRotatingFileHandler(
        LOG_PATH, when="midnight", backupCount=6, encoding="utf-8")
    fh.setLevel(logging.DEBUG)
    fh.setFormatter(json_fmt)
    _ctx = _RunContext()
    fh.addFilter(_ctx)

    # Console handler — INFO+ only so the terminal stays readable.
    sh = logging.StreamHandler(sys.stdout)
    sh.setLevel(logging.INFO)
    sh.setFormatter(plain_fmt)
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass

    root = logging.getLogger("yad2")
    root.setLevel(logging.DEBUG)  # let handlers decide their own threshold
    root.handlers.clear()
    root.addHandler(fh)
    root.addHandler(sh)

    # Optional real-time Seq handler — silently skipped if Seq is not running.
    seq_url = os.environ.get("SEQ_URL", "http://localhost:5341")
    if _SEQLOG_AVAILABLE:
        try:
            seq_handler = seqlog.SeqLogHandler(
                server_url=seq_url,
                batch_size=10,
                auto_flush_timeout=2,
            )
            seq_handler.setLevel(logging.DEBUG)
            seq_handler.addFilter(_ctx)
            root.addHandler(seq_handler)
        except Exception:  # noqa: BLE001
            pass

    root.propagate = False
    # Child loggers propagate to yad2 by default — no need to add handlers there.
    # Ensure DEBUG is not blocked at the child level.
    for child in ("yad2.scraper", "yad2.db", "yad2.notifier", "yad2.sheets",
                  "yad2.summarizer", "yad2.remind", "yad2.gauth", "yad2.bot",
                  "yad2.api"):
        lg = logging.getLogger(child)
        lg.setLevel(logging.DEBUG)
        lg.handlers.clear()
        lg.propagate = True


# --------------------------------------------------------------------------- #
# Log maintenance — prune files older than 144 h once per run
# --------------------------------------------------------------------------- #
def _drain_error_log_to_db(path: Path, store) -> None:
    """Ship new lines from a stderr capture file to app_log since last drain.

    Uses a .pos sentinel file to track the byte offset already drained.
    This avoids re-draining on Windows where long-running processes (e.g. the
    bot) hold the file open exclusively, preventing truncation.
    """
    if not path.exists():
        return
    try:
        pos_path = path.with_name(path.name + ".pos")
        file_size = path.stat().st_size
        last_pos = 0
        if pos_path.exists():
            try:
                last_pos = int(pos_path.read_text().strip())
                if last_pos > file_size:  # file was truncated externally — start over
                    last_pos = 0
            except (ValueError, OSError):
                last_pos = 0

        if file_size <= last_pos:
            return  # nothing new since last drain

        with open(path, "rb") as fh:
            fh.seek(last_pos)
            new_bytes = fh.read()

        text = new_bytes.decode("utf-8", errors="replace").strip()
        if not text:
            pos_path.write_text(str(file_size))
            return

        from datetime import timezone as _tz
        now = datetime.now(_tz.utc)
        rows = [
            {"ts": now, "run_id": None, "level": "CRITICAL",
             "logger": f"yad2.stderr.{path.stem}", "message": line, "payload": {}}
            for line in text.splitlines()
            if line.strip()
        ]
        if rows:
            store.insert_log_batch(rows)

        # Try to truncate (works when the process has exited). If it fails
        # (Windows exclusive lock), position tracking prevents re-draining.
        try:
            path.write_text("", encoding="utf-8")
            pos_path.write_text("0")
        except OSError:
            pos_path.write_text(str(file_size))

        log.debug("drained %d lines from %s to app_log (bytes %d→%d)",
                  len(rows), path.name, last_pos, file_size)
    except Exception as e:  # noqa: BLE001
        log.debug("could not drain %s: %s", path.name, e)


def _parse_line_ts(line: str) -> datetime | None:
    """Extract a timezone-aware timestamp from a log line.

    Tries JSON format first (scan.log), then plaintext Python logger format
    (bot.error.log / remind.error.log: "YYYY-MM-DD HH:MM:SS,fff LEVEL ...").
    """
    try:
        ts_str = json.loads(line).get("timestamp", "")[:19]
        return datetime.strptime(ts_str, "%Y-%m-%dT%H:%M:%S").replace(tzinfo=TZ)
    except (ValueError, json.JSONDecodeError, AttributeError):
        pass
    try:
        return datetime.strptime(line[:23], "%Y-%m-%d %H:%M:%S,%f").replace(tzinfo=TZ)
    except ValueError:
        pass
    return None


def _trim_log_by_age(path: Path, cutoff: datetime) -> None:
    """Remove lines from `path` whose leading timestamp is older than `cutoff`.
    Lines that lack a parseable timestamp (stack-trace continuations, etc.) are
    kept together with the preceding retained line."""
    text = path.read_text(encoding="utf-8", errors="replace")
    lines = text.splitlines(keepends=True)
    if not lines:
        return

    # Find the index of the first line whose timestamp >= cutoff.
    keep_from = None
    for i, line in enumerate(lines):
        ts = _parse_line_ts(line)
        if ts is not None and ts >= cutoff:
            keep_from = i
            break

    if keep_from is None:
        # All timestamped lines are older than cutoff — truncate file.
        path.write_text("", encoding="utf-8")
        # Reset drain position so the next drain starts from 0.
        pos_path = path.with_name(path.name + ".pos")
        if pos_path.exists():
            pos_path.write_text("0")
        log.debug("trimmed %s: all %d lines were older than cutoff, file cleared",
                  path.name, len(lines))
        return
    if keep_from == 0:
        return  # nothing to prune

    original_kb = path.stat().st_size // 1024
    path.write_text("".join(lines[keep_from:]), encoding="utf-8")
    # Reset drain position — byte offsets shifted after rewrite.
    pos_path = path.with_name(path.name + ".pos")
    if pos_path.exists():
        pos_path.write_text("0")
    log.debug("trimmed %s: dropped %d lines older than 144h (was %dKB, now %dKB)",
              path.name, keep_from, original_kb, path.stat().st_size // 1024)


def _prune_old_logs() -> None:
    """Keep logs from the last 144 hours (6 days).

    - TimedRotatingFileHandler backup files (scan.log.YYYY-MM-DD): deleted when
      older than 144 h (the handler already limits to 6 rotations; this is a
      belt-and-suspenders guard).
    - Unbounded stderr-capture files (bot.error.log, remind.error.log) written
      by Windows Task Scheduler: trimmed by parsing line timestamps.
    """
    cutoff = datetime.now(TZ) - timedelta(hours=144)

    # Rotated scan.log backups.
    for path in LOGS_DIR.glob("scan.log.*"):
        try:
            mtime = datetime.fromtimestamp(path.stat().st_mtime, tz=TZ)
            if mtime < cutoff:
                path.unlink()
                log.debug("pruned old log backup %s", path.name)
        except Exception as e:  # noqa: BLE001
            log.debug("could not prune %s: %s", path.name, e)

    # Task Scheduler stderr captures — trim by line timestamps.
    # bot.error.log is held open exclusively by the bot process while it runs,
    # so writes (truncation) fail; trimming still runs and succeeds when bot is stopped.
    for log_name in ("bot.error.log", "remind.error.log"):
        log_path = LOGS_DIR / log_name
        if not log_path.exists():
            continue
        try:
            _trim_log_by_age(log_path, cutoff)
        except Exception as e:  # noqa: BLE001
            log.debug("could not trim %s: %s", log_name, e)

    # DB retention + stderr drain — best-effort, one round-trip per scan run.
    # bot.error.log is excluded: its content is all bot stdout/stderr, already in
    # the DB via NeonLogHandler at proper log levels. Draining it only adds noise.
    try:
        import db as _dbm
        _s = _dbm.Store()
        if not _s.fallback:
            with _s.conn.cursor() as cur:
                cur.execute("DELETE FROM app_log WHERE ts < NOW() - INTERVAL '14 days'")
                cur.execute("DELETE FROM audit_log WHERE ts < NOW() - INTERVAL '90 days'")
            for _err_log in ("scan.error.log", "remind.error.log"):
                _drain_error_log_to_db(LOGS_DIR / _err_log, _s)
        _s.close()
    except Exception as e:  # noqa: BLE001
        log.debug("DB log pruning failed: %s", e)


# --------------------------------------------------------------------------- #
# Time / quiet hours
# --------------------------------------------------------------------------- #
def now_il() -> datetime:
    return datetime.now(TZ)


def _hhmm_to_minutes(hhmm: str) -> int:
    h, m = hhmm.split(":")
    return int(h) * 60 + int(m)


def is_quiet(now: datetime | None = None,
             quiet_start: str = "23:30", quiet_end: str = "08:30") -> bool:
    now = now or now_il()
    total = now.hour * 60 + now.minute
    start = _hhmm_to_minutes(quiet_start)
    end = _hhmm_to_minutes(quiet_end)
    if start > end:  # spans midnight
        return total >= start or total < end
    return start <= total < end


def is_summary_time(now: datetime | None = None) -> bool:
    now = now or now_il()
    return now.hour >= 21


# --------------------------------------------------------------------------- #
# CLI
# --------------------------------------------------------------------------- #
def parse_args(argv=None) -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="Yad2 rental scanner")
    ap.add_argument("--auth", action="store_true",
                    help="run Google OAuth consent only (writes token.json); "
                         "no scrape, no DB, no alerts")
    ap.add_argument("--reset", action="store_true",
                    help="DANGER: wipe ALL data in Neon + Google Sheets "
                         "(asks for confirmation three times)")
    ap.add_argument("--dry-run", action="store_true",
                    help="scrape + print only; no DB writes, no notifications")
    ap.add_argument("--human", action="store_true",
                    help="human-style sequential walk (print only, no DB); "
                         "respects YAD2_MAX_PAGES / YAD2_MAX_PER_PAGE")
    ap.add_argument("--summary", action="store_true",
                    help="send today's summary only")
    ap.add_argument("--morning", action="store_true",
                    help="force-flush all unnotified listings now (ignore quiet hours)")
    ap.add_argument("--now", action="store_true",
                    help="full run; ignore quiet hours and time gates")
    return ap.parse_args(argv)


def resolve_mode(args: argparse.Namespace) -> str:
    if args.reset:
        return "reset"
    if args.auth:
        return "auth"
    if args.dry_run:
        return "dry-run"
    if args.human:
        return "human"
    if args.summary:
        return "summary"
    if args.morning:
        return "morning"
    if args.now:
        return "now"
    return "normal"


def _load_settings() -> dict:
    """Load scan_settings from DB; falls back to SCAN_SETTINGS_DEFAULTS on any error."""
    import db as dbm
    try:
        store = dbm.Store()
        settings = store.get_scan_settings()
        _flush_and_close(store)
        return {**SCAN_SETTINGS_DEFAULTS, **settings}
    except Exception as e:  # noqa: BLE001
        log.warning("could not load scan_settings from DB: %s", e)
        return dict(SCAN_SETTINGS_DEFAULTS)


def _settings_url(settings: dict) -> str:
    """Return YAD2_SEARCH_URL env override if set, else build from settings."""
    return os.environ.get("YAD2_SEARCH_URL") or build_search_url(settings)


# --------------------------------------------------------------------------- #
# --dry-run (scrape + print only)
# --------------------------------------------------------------------------- #
def run_dry_run() -> int:
    DETAIL_SAMPLE = 12  # cap stage-2 fetches so the dry-run stays light
    log.info("=== DRY RUN (no DB writes, no notifications) ===")
    settings = _load_settings()
    url = _settings_url(settings)
    required = tuple(settings.get("required_features") or [])
    log.info("search url: %s", url)
    # known_ids empty -> treat every listing as new so we exercise stage 2.
    result = run_scrape(known_ids=set(), search_url=url,
                        detail_limit=DETAIL_SAMPLE)

    print("\n" + "=" * 78)
    print(f"STATUS        : {result.status}")
    print(f"BROWSER       : {result.channel}")
    print(f"TOTAL REPORTED: {result.total_reported}")
    print(f"PAGES SCRAPED : {result.pages_scraped}")
    print(f"LISTINGS (S1) : {len(result.listings)}")
    print(f"DETAILS (S2)  : {result.details_scraped} "
          f"(sampled up to {DETAIL_SAMPLE})")
    if result.status != "ok":
        print(f"ERROR         : {result.error}")
        print("=" * 78)
        return 1

    # Stage 1 sample
    print("\n--- STAGE 1: list-level fields (first 10) ---")
    for x in result.listings[:10]:
        print(f"  [{x['listing_id']}] ₪{x['price']} | "
              f"{x['rooms']} חד' | {x['sqm']} מ\"ר | קומה {x['floor']} | "
              f"{x['property_type']} | {x['neighborhood']} / {x['city']}")
        print(f"      {x['address']}  ->  {x['listing_url']}")

    # Stage 2 features + filter outcome
    detailed = [x for x in result.listings if x.get("_detail_scraped")]
    print(f"\n--- STAGE 2: detail features ({len(detailed)} scraped) ---")
    for x in detailed:
        miss = filters.missing_features(x["features"], required=required)
        verdict = "✅ MATCH" if not miss else f"❌ missing: {', '.join(miss)}"
        print(f"  [{x['listing_id']}] {verdict}")
        print(f"      features: {', '.join(x['features']) or '(none)'}")

    passed = filters.filter_listings(detailed, required=required)
    req = ", ".join(required) or "(none — URL pre-filtered)"
    print("\n" + "-" * 78)
    print(f"FILTER RESULT : {len(passed)} / {len(detailed)} detailed listings "
          f"match {req}")
    if not passed and required:
        print("NOTE: 0 matches is EXPECTED here — Yad2 has no structured "
              "'אמבטיה' (bathtub) field, so a listing only matches when the "
              "owner's description mentions a bath. Edit required_features in "
              "scan_settings (DB) to relax this.")
    print("=" * 78)
    return 0


# --------------------------------------------------------------------------- #
# --human (sequential human walk; scrape + print only)
# --------------------------------------------------------------------------- #
def _env_int(name: str) -> int | None:
    v = os.environ.get(name)
    try:
        return int(v) if v else None
    except ValueError:
        return None


def run_reset() -> int:
    """--reset: wipe ALL data in Neon + Google Sheets. Irreversible, so the user
    must clear THREE escalating confirmations (each asks differently and wants a
    different exact word). Any mismatch — or no input (non-interactive) — aborts
    with nothing changed."""
    checks = [
        ("⚠️  RESET will PERMANENTLY DELETE every listing, daily summary and scan\n"
         "    state from BOTH the Neon database AND the Google Sheet. There is no\n"
         "    undo and no backup. Do you understand?  Type  yes  to continue: ",
         "yes"),
        ("🔁  Second check, worded differently: everything you've collected will be\n"
         "    gone and the next scan starts from an empty slate. This cannot be\n"
         "    recovered. Are you absolutely sure?  Type  DELETE  (capitals): ",
         "DELETE"),
        ("🛑  Final confirmation. On the next keypress the Neon tables are dropped\n"
         "    and the spreadsheet tabs are cleared. Last chance to back out.\n"
         "    To wipe everything right now, type the word  RESET : ",
         "RESET"),
    ]
    for i, (prompt, expected) in enumerate(checks, start=1):
        try:
            ans = input(f"\n[{i}/3] {prompt}").strip()
        except EOFError:
            print("\nNo input (non-interactive) — reset ABORTED, nothing changed.")
            return 1
        if ans != expected:
            print(f"\nExpected '{expected}' — got something else. "
                  "Reset ABORTED, nothing changed.")
            return 1

    log.info("=== RESET (confirmed 3x) — wiping Neon + Sheets ===")
    import reset_stores
    reset_stores.reset_all(log=lambda m: print("  " + m))
    print("\n✅ Reset complete — Neon + Google Sheets wiped. Next run starts fresh.")
    return 0


def run_auth() -> int:
    """--auth: trigger the Google OAuth consent (or token refresh) only.
    Opens a browser on this machine and writes token.json. No scrape/DB/alerts."""
    import gauth
    log.info("=== GOOGLE AUTH (consent / refresh only) ===")
    creds_path = os.environ.get("GMAIL_CREDENTIALS_JSON")
    if not creds_path or not os.path.exists(creds_path):
        print("✗ credentials.json not found at GMAIL_CREDENTIALS_JSON=%s" % creds_path)
        print("  Download a Desktop-app OAuth client from Google Cloud Console "
              "and save it there, then re-run.")
        return 1
    creds = gauth.get_credentials()
    if not creds:
        print("✗ Google auth failed — check the APIs are enabled and you are a "
              "test user on the OAuth consent screen.")
        return 1
    print("✓ Google auth OK — token.json written.")
    print("  scopes:", " ".join(getattr(creds, "scopes", []) or []))
    return 0


def run_human() -> int:
    from scraper_human import run_scrape_human  # lazy: only when used

    max_pages = _env_int("YAD2_MAX_PAGES")
    max_per_page = _env_int("YAD2_MAX_PER_PAGE")
    log.info("=== HUMAN WALK (no DB writes, no notifications) "
             "max_pages=%s max_per_page=%s ===", max_pages, max_per_page)
    settings = _load_settings()
    url = _settings_url(settings)
    required = tuple(settings.get("required_features") or [])
    log.info("search url: %s", url)

    result = run_scrape_human(known_ids=set(), search_url=url,
                              max_pages=max_pages, max_per_page=max_per_page)

    print("\n" + "=" * 78)
    print(f"STATUS        : {result.status}")
    print(f"BROWSER       : {result.channel}")
    print(f"TOTAL REPORTED: {result.total_reported}")
    print(f"PAGES WALKED  : {result.pages_scraped}")
    print(f"LISTINGS      : {len(result.listings)}")
    print(f"SCANNED       : {result.details_scraped}")
    if result.status not in ("ok", "blocked"):
        print(f"ERROR         : {result.error}")
        print("=" * 78)
        return 1

    detailed = [x for x in result.listings if x.get("_detail_scraped")]
    print(f"\n--- scanned listings ({len(detailed)}) ---")
    for x in detailed:
        miss = filters.missing_features(x["features"], required=required)
        verdict = "✅ MATCH" if not miss else f"❌ missing: {', '.join(miss)}"
        print(f"  [{x['listing_id']}] ₪{x.get('price')} | {verdict}")
        print(f"      features: {', '.join(x['features']) or '(none)'}")

    passed = filters.filter_listings(detailed, required=required)
    req = ", ".join(required) or "(none — URL pre-filtered)"
    print("\n" + "-" * 78)
    print(f"FILTER RESULT : {len(passed)} / {len(detailed)} match {req}")
    print("=" * 78)
    return 0


# --------------------------------------------------------------------------- #
# Full run / morning / summary  (DB + notifications)
# --------------------------------------------------------------------------- #
def run_full(mode: str) -> int:
    """mode in {'normal','now','morning','summary'}."""
    # Lazy imports so --dry-run does not require DB/notifier/summarizer wiring.
    import audit
    import db as dbm
    import notifier as notif
    import summarizer as summ

    t_start = time.monotonic()
    now = now_il()
    today = now.date()

    store = dbm.get_store()  # Neon + Sheets (both written), JSON fallback
    from log_db import add_neon_log_handler
    add_neon_log_handler(store)
    settings = {**SCAN_SETTINGS_DEFAULTS, **store.get_scan_settings()}
    url = _settings_url(settings)
    required = tuple(settings.get("required_features") or [])

    quiet = is_quiet(now,
                     quiet_start=settings["quiet_start"],
                     quiet_end=settings["quiet_end"])
    if mode in ("now", "morning"):
        quiet = False  # these modes ignore quiet hours

    log.info("=== RUN mode=%s quiet=%s time=%s ===",
             mode, quiet, now.strftime("%Y-%m-%d %H:%M %Z"))
    log.debug("settings: price=%s-%s rooms=%s-%s area=%s balcony=%s shelter=%s "
              "warehouse=%s interval=%smin required=%s url=%s",
              settings.get("price_min"), settings.get("price_max"),
              settings.get("rooms_min"), settings.get("rooms_max"),
              settings.get("area"), settings.get("require_balcony"),
              settings.get("require_shelter"), settings.get("require_warehouse"),
              settings.get("scan_interval_minutes"),
              settings.get("required_features"), url)

    # --summary: send today's summary only; no scraping, no listing alerts.
    if mode == "summary":
        summ.send_summary(store, notif, now, force=True)
        store.record_run("summary", now, quiet)
        _flush_and_close(store)
        return 0

    # ---- scrape (all modes except summary) ----
    known = store.known_listing_ids()
    log.debug("known listing IDs in DB: %d", len(known))
    detail_limit = _env_int("YAD2_DETAIL_LIMIT")
    if detail_limit is not None:
        log.info("YAD2_DETAIL_LIMIT=%s — capping stage-2 detail fetches", detail_limit)

    t_scrape = time.monotonic()
    result = run_scrape(known_ids=known, search_url=url,
                        detail_limit=detail_limit)
    log.debug("scrape phase done: %.1fs status=%s channel=%s pages=%s total=%s listings=%s",
              time.monotonic() - t_scrape, result.status, result.channel,
              result.pages_scraped, result.total_reported, len(result.listings))

    if result.status == "blocked":
        log.warning("run blocked by Yad2")
        if not quiet:
            notif.send_block_alert()
        audit.log_event(store, audit.SCRAPER_BLOCKED,
                        {"url": url, "channel": result.channel})
        audit.log_event(store, audit.SCAN_RUN, {
            "mode": mode, "status": "blocked", "quiet": quiet,
            "duration_s": round(time.monotonic() - t_start, 1),
            "channel": result.channel,
        })
        store.record_run("blocked", now, quiet)
        _flush_and_close(store)
        return 0
    if result.status == "error":
        log.error("scrape error: %s", result.error)
        audit.log_event(store, audit.SCAN_RUN, {
            "mode": mode, "status": "error", "quiet": quiet,
            "duration_s": round(time.monotonic() - t_start, 1),
            "error": str(result.error),
        })
        store.record_run("error", now, quiet)
        _flush_and_close(store)
        return 1

    # ---- filter + persist ----
    matched = filters.filter_listings(result.listings, required=required)
    # Derive the elevator column (flagged for floors above the 2nd).
    for x in result.listings:
        x["elevator"] = filters.elevator_status(x.get("floor"), x.get("features"))

    # YAD2_DETAIL_LIMIT also caps how many NEW listings are committed per run
    # (not just Playwright visits). Without this, a reset DB would flood all N
    # listings in one batch even with detail_limit=1, since REQUIRED_FEATURES is
    # empty and every listing passes the filter. With the cap, unseen extras are
    # simply skipped and picked up on the next run — giving a 1-per-run drip.
    if detail_limit is not None:
        new_ordered = [x["listing_id"] for x in result.listings
                       if x["listing_id"] not in known]
        keep_new = set(new_ordered[:detail_limit])
        result.listings = [x for x in result.listings
                           if x["listing_id"] in known or x["listing_id"] in keep_new]
        matched = [x for x in matched
                   if x["listing_id"] in known or x["listing_id"] in keep_new]
        if len(new_ordered) > detail_limit:
            log.info("YAD2_DETAIL_LIMIT: keeping %s of %s new listings; "
                     "%s deferred to next run",
                     detail_limit, len(new_ordered), len(new_ordered) - detail_limit)

    log.info("scraped=%s detailed=%s matched=%s",
             len(result.listings), result.details_scraped, len(matched))
    log.debug("matched listing IDs: %s",
              [x["listing_id"] for x in matched] if matched else "(none)")
    log.debug("all scraped listing IDs: %s", [x["listing_id"] for x in result.listings])

    # Upsert ALL seen listings (last_seen / price_history); only matched ones
    # are eligible for notification (inserted with notified_at NULL).
    t_db = time.monotonic()
    store.upsert_listings(result.listings,
                          matched_ids={m["listing_id"] for m in matched},
                          today=today)
    log.debug("db upsert phase done: %.1fs", time.monotonic() - t_db)

    # Listings absent from this scrape for 2+ calendar days get removed_at stamped;
    # alerted below outside quiet hours. Skip if the scrape was incomplete (missed
    # pages) to avoid false "removed" alerts for listings that just weren't fetched.
    scraped_ids = {x["listing_id"] for x in result.listings}
    total = result.total_reported or 0
    expected_pages = max(1, (total + 39) // 40) if total else None
    log.debug("removal check: scraped_ids=%d expected_pages=%s actual_pages=%s",
              len(scraped_ids), expected_pages, result.pages_scraped)
    if expected_pages and result.pages_scraped < expected_pages:
        log.warning("partial scrape (%s/%s pages) — skipping removal marking",
                    result.pages_scraped, expected_pages)
        newly_removed = []
    else:
        newly_removed = store.mark_removed_if_absent(
            scraped_ids, today, settings["scan_interval_minutes"])
        if newly_removed:
            log.info("marked %s listings as removed: %s", len(newly_removed),
                     ", ".join(r["listing_id"] for r in newly_removed))

    # ---- quiet hours: save only, suppress notifications ----
    if quiet:
        log.info("quiet hours — saved, suppressed")
        log.debug("total run elapsed: %.1fs", time.monotonic() - t_start)
        audit.log_event(store, audit.SCAN_RUN, {
            "mode": mode, "status": "ok-quiet", "quiet": True,
            "duration_s": round(time.monotonic() - t_start, 1),
            "pages_scraped": result.pages_scraped,
            "total_reported": result.total_reported,
            "listings_seen": len(result.listings),
            "new_matched": len(matched),
            "newly_removed": len(newly_removed),
            "channel": result.channel,
        })
        store.record_run("ok-quiet", now, quiet)
        _flush_and_close(store)
        return 0

    # ---- notify (morning forces a consolidated batch) ----
    # Read the post-quiet flag BEFORE record_run overwrites it.
    first_after_quiet = store.is_first_run_after_quiet(now)
    log.debug("notify phase: first_after_quiet=%s morning=%s",
              first_after_quiet, mode == "morning")

    t_notify = time.monotonic()
    n_new = notif.flush_unnotified(store, now,
                                   morning=(mode == "morning"),
                                   night_summary=first_after_quiet)
    n_removed = notif.flush_removed(store, now)
    n_reopened = notif.flush_reopened(store, now)
    n_price = notif.flush_price_changes(store, now)
    log.debug("notify phase done: %.1fs (new=%d removed=%d reopened=%d price=%d)",
              time.monotonic() - t_notify, n_new, n_removed, n_reopened, n_price)

    # ---- daily summary at/after 21:00, once per day (not in morning mode) ----
    if mode != "morning" and is_summary_time(now):
        summ.send_summary(store, notif, now, force=False)

    audit.log_event(store, audit.SCAN_RUN, {
        "mode": mode, "status": "ok", "quiet": quiet,
        "duration_s": round(time.monotonic() - t_start, 1),
        "pages_scraped": result.pages_scraped,
        "total_reported": result.total_reported,
        "listings_seen": len(result.listings),
        "new_matched": len(matched),
        "newly_removed": len(newly_removed),
        "notified_new": n_new, "notified_removed": n_removed,
        "notified_reopened": n_reopened, "notified_price": n_price,
        "channel": result.channel,
    })
    store.record_run("ok", now, quiet)
    _flush_and_close(store)
    log.debug("total run elapsed: %.1fs", time.monotonic() - t_start)
    return 0


# --------------------------------------------------------------------------- #
def main(argv=None) -> int:
    setup_logging()
    _prune_old_logs()
    args = parse_args(argv)
    mode = resolve_mode(args)
    load_dotenv(PROJECT_DIR / ".env")
    log.debug("starting: mode=%s pid=%d", mode, os.getpid())

    # Optional: start the bot polling thread so recipients can interact with
    # the menu while the scan process is alive. For continuous interactivity
    # run `python bot.py` as a separate long-lived process instead.
    _bot_polling = os.environ.get("BOT_POLLING") == "1"
    if _bot_polling:
        import bot as _bot
        import db as _db_mod
        _bot_store = _db_mod.get_store()
        _bot.setup_menu_button()
        _bot.start_polling(_bot_store)

    try:
        if mode == "reset":
            return run_reset()
        if mode == "auth":
            return run_auth()
        if mode == "dry-run":
            return run_dry_run()
        if mode == "human":
            return run_human()
        return run_full(mode)
    except Exception:  # noqa: BLE001 — graceful exit, never crash unhandled
        log.exception("fatal error in main")
        return 1
    finally:
        if _bot_polling:
            _bot.stop_polling()
            _bot_store.close()


if __name__ == "__main__":
    raise SystemExit(main())
