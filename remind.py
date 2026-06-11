"""
remind.py — dispatch due listing reminders via Telegram + Gmail.

The web app stores user-scheduled reminders in listing_user_meta.notifications
(a JSONB array of {id, message, scheduledAt, sentAt?}). This script finds the
entries whose scheduledAt has passed and sentAt is missing, sends each via
notifier.tg_send_message + notifier.gmail_send, and stamps sentAt so they are
never re-sent. Intended to run every 5 minutes from Windows Task Scheduler:

    python C:\\Users\\PC\\Desktop\\dev\\yad2-scanner\\remind.py
    (working dir: C:\\Users\\PC\\Desktop\\dev\\yad2-scanner)

Pass --test (or set YAD2_NOTIFY_TEST=1) to deliver ONLY to the test
recipients (TEST_TELEGRAM_CHAT_ID / TEST_GMAIL_USER in .env) instead of the
real recipient list — see notifier._test_mode().

Delivery is best-effort (notifier never raises); a notification is stamped
after its send attempt, mirroring the scanner's flush semantics.
"""

from __future__ import annotations

import html
import json
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

PROJECT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(PROJECT_DIR))

if "--test" in sys.argv:
    os.environ["YAD2_NOTIFY_TEST"] = "1"

from dotenv import load_dotenv  # noqa: E402

load_dotenv(PROJECT_DIR / ".env")

import psycopg2  # noqa: E402

import notifier  # noqa: E402

logging.basicConfig(level=logging.INFO,
                    format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("yad2.remind")

# Rows that contain at least one due, unsent notification.
DUE_ROWS_SQL = """
SELECT lum.listing_id, lum.notifications
FROM listing_user_meta lum
WHERE EXISTS (
  SELECT 1 FROM jsonb_array_elements(lum.notifications) n
  WHERE n->>'sentAt' IS NULL
    AND (n->>'scheduledAt')::timestamptz <= now()
)
"""


def _parse_ts(value: str) -> datetime | None:
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return None


def _is_due(n: dict, now: datetime) -> bool:
    if n.get("sentAt"):
        return False
    ts = _parse_ts(n.get("scheduledAt") or "")
    return ts is not None and ts <= now


def _reminder_html(message: str) -> str:
    body = html.escape(message).replace("\n", "<br>")
    return (
        "<div dir='rtl' style='font-family:Arial,sans-serif'>"
        "<h2>🔔 תזכורת</h2>"
        f"<p>{body}</p>"
        "</div>"
    )


def main() -> int:
    url = os.environ.get("DATABASE_URL")
    if not url:
        log.error("DATABASE_URL is not set — aborting")
        return 1

    conn = psycopg2.connect(url, connect_timeout=15)
    conn.autocommit = True
    sent_total = 0
    try:
        with conn.cursor() as cur:
            cur.execute(DUE_ROWS_SQL)
            rows = cur.fetchall()

        now = datetime.now(timezone.utc)
        for listing_id, notifications in rows:
            notifications = notifications or []
            changed = False
            for n in notifications:
                if not _is_due(n, now):
                    continue
                message = n.get("message") or ""
                log.info("sending reminder %s for listing %s", n.get("id"), listing_id)
                notifier.tg_send_message(f"🔔 {message}")
                notifier.gmail_send(f"🔔 תזכורת — {listing_id}",
                                    _reminder_html(message))
                n["sentAt"] = (datetime.now(timezone.utc)
                               .isoformat().replace("+00:00", "Z"))
                changed = True
                sent_total += 1
            if changed:
                with conn.cursor() as cur:
                    cur.execute(
                        "UPDATE listing_user_meta SET notifications = %s::jsonb "
                        "WHERE listing_id = %s",
                        (json.dumps(notifications, ensure_ascii=False), listing_id))
    finally:
        conn.close()

    log.info("done — %d reminder(s) sent", sent_total)
    return 0


if __name__ == "__main__":
    sys.exit(main())
