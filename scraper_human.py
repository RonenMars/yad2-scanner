"""
scraper_human.py — sequential, human-like Yad2 scraping (alternative to the
two-stage scraper.py).

It browses the way a person does, in ONE tab so the recording is a single
continuous video:

    load search results (page 1)
      -> click into listing 1 -> scan it -> go back
      -> click into listing 2 -> scan it -> go back
      -> ... every listing on the page
    -> click 'next page' -> repeat the loop
    -> ... until the last results page.

Anti-block: randomised waits + tiny, human-sized scrolls (and an occasional
hover) throughout. It REUSES scraper.py's hardening so both scrapers stay in
sync:
  #1 genuine User-Agent (no override for real Chrome/Edge),
  #2 persistent context (cf_clearance cookie survives between runs),
  #3 no --no-sandbox,
plus the same parsing, feature derivation, video recording + mp4 conversion,
and block detection.

This file never writes to the DB. Run it directly:
    python scraper_human.py
Optional caps (handy for a quick test / smaller live footprint):
    YAD2_MAX_PAGES=1 YAD2_MAX_PER_PAGE=3 python scraper_human.py
Recording is on by default (videos/run-<ts>/), disable with YAD2_RECORD_VIDEO=0,
headed with YAD2_HEADED=1 — all exactly like scraper.py.
"""

from __future__ import annotations

import logging
import os
import random
import re
import time

from patchright.sync_api import sync_playwright, TimeoutError as PWTimeout

from scraper import (
    ScrapeResult, DEFAULT_SEARCH_URL,
    _launch_persistent, _resolve_video_dir, _convert_videos_to_mp4,
    _prune_old_video_runs, _dismiss_cookies, _looks_blocked, _human_delay,
    _read_total, _read_page_count, _click_next_page, _page_url,
    _goto_with_retry, _build_stage1, _derive_features, _to_int,
    _parse_info_line1, _JS_CARDS, _JS_DETAIL,
)

log = logging.getLogger("yad2.scraper")  # share the configured logger tree


# --------------------------------------------------------------------------- #
# Human-like behaviour
# --------------------------------------------------------------------------- #
def _safe_close(pop) -> None:
    try:
        pop.close()
    except Exception:  # noqa: BLE001
        pass


def _tiny_scroll(page, rounds: int | None = None) -> None:
    """A few small wheel scrolls (mostly down, occasionally up) with short
    random pauses — what a person does while glancing over a page. Distinct from
    scraper.py's full-page _scroll_through."""
    try:
        rounds = rounds if rounds is not None else random.randint(2, 4)
        for _ in range(rounds):
            dy = random.randint(120, 420)
            if random.random() < 0.25:
                dy = -random.randint(80, 220)  # occasional scroll back up
            page.mouse.wheel(0, dy)
            _human_delay(0.4, 1.1)
    except Exception as e:  # noqa: BLE001 — best-effort
        log.debug("tiny scroll failed: %s", e)


def _extract_detail(page, retries: int = 6) -> dict:
    """Run the detail extractor, retrying until the amenities grid / more-details
    actually populate. The click path lands on the detail page faster than a full
    navigation, so the section shell can exist before its <li> chips render —
    without this poll we'd read an empty grid (0 features)."""
    data: dict = {}
    for _ in range(retries):
        try:
            data = page.evaluate(_JS_DETAIL)
        except Exception as e:  # noqa: BLE001
            log.debug("detail evaluate failed: %s", e)
            data = {}
        if data.get("grid") or data.get("md"):
            return data
        _human_delay(0.7, 1.3)
    return data


def _enrich_from_detail(listing: dict, data: dict) -> None:
    """Fill list-level fields from the (cleaner) detail page when missing —
    mirrors scraper._scrape_detail's enrichment."""
    md = data.get("md", {})
    title_main = (data.get("title") or "").split("|")[0].strip()
    t1 = _parse_info_line1(title_main)
    if not listing.get("property_type"):
        listing["property_type"] = t1["property_type"]
    if not listing.get("neighborhood"):
        listing["neighborhood"] = t1["neighborhood"]
    if not listing.get("city"):
        listing["city"] = t1["city"]
    if not listing.get("sqm"):
        listing["sqm"] = _to_int(md.get("square-meter-build-value"))
    if not listing.get("floor"):
        bd = data.get("bdText") or ""
        if "קרקע" in bd:
            listing["floor"] = "קרקע"
        else:
            m = re.search(r"קומה\s*(\d+)", bd)
            if m:
                listing["floor"] = m.group(1)


def _enter_scan_back(page, card: dict, result: ScrapeResult) -> dict:
    """Click into one listing on the results page, scan its detail, then go back
    to the results list. Operates on the SINGLE shared page (one video)."""
    lid = card["listing_id"]
    listing = dict(card)

    # --- open the listing (a real, human click on its card link) ---
    # Yad2 cards open in a NEW TAB (target=_blank); force same-tab so our single
    # page can go_back (keeps the whole walk in ONE continuous video).
    try:
        link = page.locator(f"a[href*='{lid}']").first
        link.scroll_into_view_if_needed(timeout=8000)
        try:
            link.evaluate("el => el.setAttribute('target', '_self')")
        except Exception:  # noqa: BLE001
            pass
        _human_delay(0.4, 1.0)
        try:
            link.hover(timeout=3000)
        except Exception:  # noqa: BLE001 — hover is optional flavour
            pass
        _human_delay(0.2, 0.6)
        link.click(timeout=10000)
        # Make sure we actually navigated in-tab; fall back to goto if not.
        try:
            page.wait_for_url("**/item/**", timeout=8000)
        except PWTimeout:
            if "/item/" not in page.url:
                log.info("click didn't navigate in-tab for %s — using goto", lid)
                _goto_with_retry(page, card["listing_url"])
    except Exception as e:  # noqa: BLE001
        log.warning("could not open listing %s: %s", lid, e)
        return listing

    # --- scan the detail page ---
    try:
        page.wait_for_selector(
            "section[data-testid='whats-in-property-section-section'],"
            "[data-testid='more-details-section-section']",
            timeout=20000,
        )
    except PWTimeout:
        if _looks_blocked(page):
            log.warning("listing %s appears blocked", lid)
            result.status = "blocked"
            return listing

    _tiny_scroll(page)               # glance over the listing
    _human_delay(0.5, 1.5)
    try:
        data = _extract_detail(page)
        if not (data.get("grid") or data.get("md")):
            log.warning("detail %s rendered empty after retries", lid)
        listing["features"] = _derive_features(
            data.get("grid", []), data.get("md", {}), data.get("description", ""))
        listing["_detail_scraped"] = True
        _enrich_from_detail(listing, data)
        result.details_scraped += 1
    except Exception as e:  # noqa: BLE001
        log.warning("scan failed for %s: %s", lid, e)

    # --- back to the results list ---
    _human_delay(0.6, 1.6)
    try:
        page.go_back(wait_until="domcontentloaded")
    except Exception as e:  # noqa: BLE001
        log.warning("go_back failed for %s (%s)", lid, e)
    try:
        page.wait_for_selector("a[href*='/realestate/item/']", timeout=20000)
    except PWTimeout:
        log.warning("results list did not re-render after %s", lid)
    _human_delay(0.8, 2.0)
    return listing


# --------------------------------------------------------------------------- #
# Public entry point
# --------------------------------------------------------------------------- #
def run_scrape_human(known_ids: set | None = None,
                     search_url: str = DEFAULT_SEARCH_URL,
                     max_pages: int | None = None,
                     max_per_page: int | None = None) -> ScrapeResult:
    """Walk every results page, entering each listing in turn (skipping any id in
    `known_ids`), scanning it, and going back. Caps are optional. Never raises —
    blocks/errors are returned as a status. Does not touch the DB."""
    known_ids = known_ids or set()
    result = ScrapeResult()
    video_dir = _resolve_video_dir()  # always-on recording (unless disabled)
    collected: dict[str, dict] = {}

    try:
        with sync_playwright() as p:
            ctx, channel = _launch_persistent(p, video_dir)
            result.channel = channel
            # Reuse the persistent context's default page (no extra blank video);
            # auto-close any popup tab a stray target=_blank might still spawn.
            page = ctx.pages[0] if ctx.pages else ctx.new_page()
            page.on("popup", lambda pop: _safe_close(pop))
            try:
                page.goto(search_url, wait_until="domcontentloaded")
                _human_delay(2, 4)
                _dismiss_cookies(page)
                try:
                    page.wait_for_selector(
                        "a[href*='/realestate/item/']", timeout=20000)
                except PWTimeout:
                    if _looks_blocked(page):
                        result.status = "blocked"
                        return result

                total = _read_total(page)
                result.total_reported = total
                page_count = _read_page_count(page, total)
                if max_pages:
                    page_count = min(page_count, max_pages)
                log.info("human walk: total=%s pages=%s", total, page_count)

                for page_no in range(1, page_count + 1):
                    if page_no > 1:
                        # real click on the pagination control (URL nav fallback)
                        if not _click_next_page(page, page_no):
                            url = _page_url(search_url, page_no)
                            if not _goto_with_retry(page, url):
                                log.warning("page %s failed -> stop", page_no)
                                break
                        _human_delay(2, 4)
                        _dismiss_cookies(page)
                        try:
                            page.wait_for_selector(
                                "a[href*='/realestate/item/']", timeout=20000)
                        except PWTimeout:
                            log.warning("page %s: no listings -> skip", page_no)
                            continue

                    _tiny_scroll(page)  # look over the results before diving in
                    cards = [_build_stage1(c) for c in page.evaluate(_JS_CARDS)]
                    todo = [c for c in cards if c["listing_id"] not in collected]
                    if max_per_page:
                        todo = todo[:max_per_page]
                    log.info("page %s: walking %s listings", page_no, len(todo))

                    for idx, card in enumerate(todo, start=1):
                        lid = card["listing_id"]
                        if lid in known_ids:
                            collected[lid] = card  # already known — don't re-enter
                            continue
                        log.info("  [p%s %s/%s] entering %s",
                                 page_no, idx, len(todo), lid)
                        listing = _enter_scan_back(page, card, result)
                        collected[lid] = listing
                        log.info("  [p%s %s/%s] %s -> %s features",
                                 page_no, idx, len(todo), lid,
                                 len(listing.get("features", [])))
                        if result.status == "blocked":
                            break
                        _human_delay(1.5, 4.0)  # pause between listings

                    result.pages_scraped += 1
                    if result.status == "blocked":
                        log.warning("blocked mid-walk -> stopping")
                        break
                    _human_delay(2, 5)

                result.listings = list(collected.values())
                return result
            finally:
                page.close()
                ctx.close()
    except Exception as e:  # noqa: BLE001 — never crash the run
        log.exception("human scrape failed")
        result.status = "error"
        result.error = str(e)
        result.listings = list(collected.values())
        return result
    finally:
        if video_dir:
            _convert_videos_to_mp4(video_dir)
            keep = _to_int(os.environ.get("YAD2_VIDEO_KEEP")) or 50
            _prune_old_video_runs(os.path.dirname(video_dir), keep)


# --------------------------------------------------------------------------- #
# Direct run (print-only; no DB, like --dry-run)
# --------------------------------------------------------------------------- #
def _main() -> int:
    import sys
    import filters

    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass

    max_pages = _to_int(os.environ.get("YAD2_MAX_PAGES"))
    max_per_page = _to_int(os.environ.get("YAD2_MAX_PER_PAGE"))
    log.info("=== HUMAN WALK (print only, no DB) "
             "max_pages=%s max_per_page=%s ===", max_pages, max_per_page)

    result = run_scrape_human(known_ids=set(),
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
        miss = filters.missing_features(x["features"])
        verdict = "✅ MATCH" if not miss else f"❌ missing: {', '.join(miss)}"
        print(f"  [{x['listing_id']}] ₪{x.get('price')} | {verdict}")
        print(f"      features: {', '.join(x['features']) or '(none)'}")

    passed = filters.filter_listings(detailed)
    req = ", ".join(filters.REQUIRED_FEATURES) or "(none — URL pre-filtered)"
    print("\n" + "-" * 78)
    print(f"FILTER RESULT : {len(passed)} / {len(detailed)} match {req}")
    print("=" * 78)
    return 0


if __name__ == "__main__":
    raise SystemExit(_main())
