"""
refresh_images.py - back-fill the `images` column for existing listings.

Re-opens each listing detail page via patchright and UPDATE-s only the
`images` column. Never touches notified_at, seen_listings, or any other
field - no alerts will be sent.

Usage:
    .venv/Scripts/python.exe refresh_images.py           # all with images IS NULL
    .venv/Scripts/python.exe refresh_images.py --all     # re-scrape even non-null
    .venv/Scripts/python.exe refresh_images.py --limit 5 # cap at N listings
"""

from __future__ import annotations

import argparse
import json
import logging
import pathlib
import sys
import time

from dotenv import load_dotenv

load_dotenv(pathlib.Path(__file__).parent / ".env")

from patchright.sync_api import sync_playwright

import db
import scraper

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("yad2.refresh_images")


def _fetch_listings(conn, *, refresh_all: bool) -> list[dict]:
    with conn.cursor() as cur:
        if refresh_all:
            cur.execute(
                "SELECT listing_id, listing_url FROM listings ORDER BY date_found DESC"
            )
        else:
            cur.execute(
                "SELECT listing_id, listing_url FROM listings "
                "WHERE images IS NULL OR images::text = '[]' "
                "ORDER BY date_found DESC"
            )
        return [{"listing_id": r[0], "listing_url": r[1]} for r in cur.fetchall()]


def _update_images(conn, listing_id: str, images: list) -> None:
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE listings SET images = %s WHERE listing_id = %s",
            (json.dumps(images, ensure_ascii=False), listing_id),
        )
    # conn.autocommit = True (set by Store._connect), so no explicit commit needed


def main() -> None:
    parser = argparse.ArgumentParser(description="Back-fill listing images")
    parser.add_argument("--overwrite-images", "--all", dest="refresh_all",
                        action="store_true",
                        help="Re-scrape and overwrite images even for listings that already have them")
    parser.add_argument("--limit", type=int, default=None,
                        help="Process at most N listings")
    args = parser.parse_args()

    store = db.get_store()
    neon_store = store.base  # primary Neon Store (conn is None in JSON fallback)
    if neon_store.fallback:
        log.error("no Neon connection — check DATABASE_URL in .env")
        sys.exit(1)
    conn = neon_store.conn

    rows = _fetch_listings(conn, refresh_all=args.refresh_all)
    if args.limit:
        rows = rows[: args.limit]

    if not rows:
        log.info("nothing to refresh — all listings already have images")
        return

    log.info("refreshing images for %d listing(s)", len(rows))

    ok = failed = 0
    video_dir = scraper._resolve_video_dir()

    with sync_playwright() as p:
        ctx, channel = scraper._launch_persistent(p, video_dir)
        try:
            for i, row in enumerate(rows, start=1):
                lid = row["listing_id"]
                url = row["listing_url"]
                if not url:
                    log.warning("%d/%d %s — no listing_url, skipping", i, len(rows), lid)
                    failed += 1
                    continue

                listing = {"listing_id": lid, "listing_url": url, "features": []}
                success = scraper._scrape_detail(ctx, listing)

                if success:
                    images = listing.get("images") or []
                    _update_images(conn, lid, images)
                    if images:
                        log.info("%d/%d %s — %d image(s) saved", i, len(rows), lid, len(images))
                    else:
                        log.warning("%d/%d %s — 0 images (no gallery section on page)", i, len(rows), lid)
                    ok += 1
                else:
                    log.warning("%d/%d %s — detail scrape failed, skipping", i, len(rows), lid)
                    failed += 1

                if i < len(rows):
                    time.sleep(5)
        finally:
            try:
                ctx.close()
            except (KeyboardInterrupt, Exception):
                pass  # browser already torn down or interrupted — safe to ignore

    if video_dir:
        scraper._convert_videos_to_mp4(video_dir)

    store.close()
    log.info("done: %d updated, %d failed", ok, failed)
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
