"""
reset_stores.py — DANGER: wipe ALL scanner data so the next run starts fresh.

Drops + recreates the Neon tables (picking up any schema change), clears the
Google Sheet tabs and rewrites their headers, and removes the local JSON backup.
Requires an explicit --yes so it can't be run by accident.

    python reset_stores.py --yes
"""

from __future__ import annotations

import sys
from pathlib import Path

from dotenv import load_dotenv

load_dotenv(Path(__file__).resolve().parent / ".env")


def main() -> int:
    if "--yes" not in sys.argv:
        print("Refusing without --yes (this deletes ALL listings/summaries).")
        return 1

    # --- Neon: drop + recreate (so new columns like `elevator` apply) ---
    import db
    s = db.Store()
    if s.fallback:
        print("Neon: not connected (fallback) — skipped.")
    else:
        with s.conn.cursor() as cur:
            cur.execute("DROP TABLE IF EXISTS listings, seen_listings, "
                        "daily_summaries, scan_state CASCADE;")
            cur.execute(db.DDL)
        print("Neon: tables dropped + recreated.")
    s.close()

    # --- Google Sheets: clear every tab + rewrite headers ---
    import sheets_store as ss
    store = ss.SheetsStore.maybe_create()
    if not store:
        print("Sheets: not configured — skipped.")
    else:
        for tab in ss.TABS:
            store.svc.spreadsheets().values().clear(
                spreadsheetId=store.sid, range=f"{tab}!A:Z").execute()
            store.svc.spreadsheets().values().update(
                spreadsheetId=store.sid, range=f"{tab}!A1",
                valueInputOption="RAW",
                body={"values": [ss.HEADERS[tab]]}).execute()
        print(f"Sheets: {len(ss.TABS)} tabs cleared + headers rewritten.")

    # --- local JSON backups ---
    here = Path(__file__).resolve().parent
    for name in ("listings_backup.json", "listings_backup.json.synced"):
        p = here / name
        if p.exists():
            p.unlink()
            print(f"removed {name}")

    print("RESET COMPLETE.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
