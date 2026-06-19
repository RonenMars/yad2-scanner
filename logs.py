"""logs.py — view and filter app_log / audit_log from Neon (or local JSONL fallback).

Usage:
  python logs.py                              # last 50 app_log rows
  python logs.py --table audit               # audit_log
  python logs.py --level ERROR               # errors only
  python logs.py --run d83bab42             # one run_id
  python logs.py --logger yad2.scraper      # one logger prefix
  python logs.py --event-type listing.new   # audit: one event type
  python logs.py --listing <listing_id>     # audit: one listing
  python logs.py --since 2026-06-14        # rows after date
  python logs.py --limit 200               # row cap (max 500)
  python logs.py --json                    # emit NDJSON (pipe to jq / lnav)
  python logs.py --file                    # read local JSONL fallback only
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

PROJECT_DIR = Path(__file__).parent

# ── ANSI colours (disabled when not a TTY) ──────────────────────────────────
_USE_COLOUR = sys.stdout.isatty()

_LEVEL_COLOUR = {
    "DEBUG":   "\033[2m",       # dim
    "INFO":    "\033[32m",      # green
    "WARNING": "\033[33m",      # yellow
    "ERROR":   "\033[31m",      # red
    "CRITICAL":"\033[1;31m",    # bold red
}
_RESET = "\033[0m"


def _colour(text: str, code: str) -> str:
    return f"{code}{text}{_RESET}" if _USE_COLOUR else text


def _level_str(level: str) -> str:
    return _colour(f"{level:<8}", _LEVEL_COLOUR.get(level, ""))


# ── Formatting ───────────────────────────────────────────────────────────────

def _fmt_ts(ts) -> str:
    s = str(ts)
    # keep only up to seconds: 2026-06-15T09:11:38
    return s[:19].replace("T", " ")


def _fmt_payload(payload) -> str:
    if not payload:
        return ""
    if isinstance(payload, str):
        try:
            payload = json.loads(payload)
        except Exception:
            return payload
    if isinstance(payload, dict) and not payload:
        return ""
    # short repr — inline key=value pairs, skip empty/null
    parts = [f"{k}={v}" for k, v in payload.items() if v not in (None, "", {}, [])]
    return "  {" + "  ".join(parts[:6]) + ("…" if len(parts) > 6 else "") + "}"


def _print_app_row(row: dict) -> None:
    ts = _fmt_ts(row.get("ts", ""))
    level = (row.get("level") or "").upper()
    run = (row.get("run_id") or "")[:8]
    logger = (row.get("logger") or "").replace("yad2.", "")
    msg = row.get("message") or ""
    payload = _fmt_payload(row.get("payload"))
    run_part = _colour(f"[{run}]", "\033[36m") if run else "        "
    logger_part = _colour(f"{logger:<16}", "\033[35m")
    print(f"{ts}  {_level_str(level)} {run_part} {logger_part} {msg}{payload}")


def _print_audit_row(row: dict) -> None:
    ts = _fmt_ts(row.get("ts", ""))
    event = (row.get("event_type") or "")
    actor = (row.get("actor") or "")
    lid = (row.get("listing_id") or "")
    payload = _fmt_payload(row.get("payload"))
    event_part = _colour(f"{event:<24}", "\033[36m")
    actor_part = _colour(f"{actor:<12}", "\033[35m")
    lid_part = f" listing={lid}" if lid else ""
    print(f"{ts}  {event_part} {actor_part}{lid_part}{payload}")


# ── Local JSONL fallback ─────────────────────────────────────────────────────

def _read_local_app(args) -> list[dict]:
    p = PROJECT_DIR / "logs" / "scan.log"
    if not p.exists():
        print(f"[logs.py] file not found: {p}", file=sys.stderr)
        return []
    rows = []
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except Exception:
            continue
        # normalise field names (scan.log uses "timestamp" not "ts", "level" not "level")
        if "timestamp" in row and "ts" not in row:
            row["ts"] = row.pop("timestamp")
        if args.level and (row.get("level") or "").upper() != args.level.upper():
            continue
        if args.run and row.get("run_id") != args.run:
            continue
        if args.logger and not (row.get("logger") or "").startswith(args.logger):
            continue
        if args.since and str(row.get("ts", "")) < args.since:
            continue
        rows.append(row)
    # scan.log is oldest-first; reverse so newest rows appear last (matches --limit tail)
    rows = rows[-args.limit:]
    return rows


def _read_local_audit(args) -> list[dict]:
    p = PROJECT_DIR / "logs" / "audit_log.jsonl"
    if not p.exists():
        print(f"[logs.py] file not found: {p}", file=sys.stderr)
        return []
    rows = []
    for line in p.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            row = json.loads(line)
        except Exception:
            continue
        if args.event_type and row.get("event_type") != args.event_type:
            continue
        if args.listing and row.get("listing_id") != args.listing:
            continue
        if args.since and str(row.get("ts", "")) < args.since:
            continue
        rows.append(row)
    return rows[-args.limit:]


# ── DB queries ───────────────────────────────────────────────────────────────

def _load_store():
    from dotenv import load_dotenv
    load_dotenv(PROJECT_DIR / ".env")
    import db as dbm
    return dbm.get_store()


def _fetch_app(args, store) -> list[dict]:
    return store.get_log_records(
        level=args.level.upper() if args.level else None,
        run_id=args.run or None,
        logger_name=args.logger or None,
        limit=args.limit,
        since=args.since or None,
    )


def _fetch_audit(args, store) -> list[dict]:
    return store.get_audit_events(
        event_type=args.event_type or None,
        listing_id=args.listing or None,
        limit=args.limit,
        since=args.since or None,
    )


# ── Entry point ──────────────────────────────────────────────────────────────

def parse_args(argv=None):
    p = argparse.ArgumentParser(
        description="View app_log / audit_log from Neon (or local JSONL).",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    p.add_argument("--table", choices=["app", "audit"], default="app",
                   help="Which log table to query (default: app)")
    p.add_argument("--level", metavar="LEVEL",
                   help="Filter app_log by level: DEBUG INFO WARNING ERROR")
    p.add_argument("--run", metavar="RUN_ID",
                   help="Filter app_log by run_id (prefix OK)")
    p.add_argument("--logger", metavar="LOGGER",
                   help="Filter app_log by logger name prefix (e.g. yad2.scraper)")
    p.add_argument("--event-type", metavar="EVENT_TYPE",
                   help="Filter audit_log by event_type")
    p.add_argument("--listing", metavar="LISTING_ID",
                   help="Filter audit_log by listing_id")
    p.add_argument("--since", metavar="YYYY-MM-DD",
                   help="Only rows at or after this date/timestamp")
    p.add_argument("--limit", type=int, default=50,
                   help="Max rows (default 50, max 500)")
    p.add_argument("--json", action="store_true",
                   help="Emit NDJSON — pipe to jq, lnav, or Seq ingest")
    p.add_argument("--file", action="store_true",
                   help="Read local JSONL files instead of querying Neon")
    return p.parse_args(argv)


def main(argv=None):
    args = parse_args(argv)
    args.limit = min(max(args.limit, 1), 500)

    # ── fetch ────────────────────────────────────────────────────────────────
    if args.file:
        rows = _read_local_app(args) if args.table == "app" else _read_local_audit(args)
    else:
        try:
            store = _load_store()
        except Exception as exc:
            print(f"[logs.py] DB unavailable ({exc}), falling back to local files",
                  file=sys.stderr)
            rows = _read_local_app(args) if args.table == "app" else _read_local_audit(args)
        else:
            rows = _fetch_app(args, store) if args.table == "app" else _fetch_audit(args, store)
            store.close()

    if not rows:
        print("(no rows)", file=sys.stderr)
        return

    # ── emit ─────────────────────────────────────────────────────────────────
    if args.json:
        for row in rows:
            print(json.dumps(row, ensure_ascii=False, default=str))
        return

    # header
    if args.table == "app":
        hdr = f"{'timestamp':<19}  {'level':<8} {'run_id':<10} {'logger':<16} message"
    else:
        hdr = f"{'timestamp':<19}  {'event_type':<24} {'actor':<12} listing_id / payload"
    try:
        cols = os.get_terminal_size().columns
    except OSError:
        cols = 120
    sep_char = "─" if sys.stdout.encoding and sys.stdout.encoding.upper() in ("UTF-8", "UTF8") else "-"
    sep = sep_char * min(120, cols)
    print(_colour(hdr, "\033[1m"))
    print(_colour(sep, "\033[2m"))

    # DB returns newest-first; reverse to print chronologically with newest at bottom
    for row in reversed(rows):
        if args.table == "app":
            _print_app_row(row)
        else:
            _print_audit_row(row)

    print(_colour(sep, "\033[2m"), file=sys.stderr)
    print(f"({len(rows)} rows)", file=sys.stderr)


if __name__ == "__main__":
    main()
