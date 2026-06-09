"""
fetch_all_features.py — one-off tool to discover all possible feature chip texts
on Yad2 listing detail pages (both present ✅ and absent ❌ chips).

Run from the yad2-scanner directory:
    python fetch_all_features.py

Opens the search results page, visits the first N listings, collects every
<li> chip text from the whats-in-property-section-section, and prints the
deduplicated sorted list. Does NOT touch the DB.
"""

from __future__ import annotations

import logging
import sys
from collections import Counter

from patchright.sync_api import sync_playwright, TimeoutError as PWTimeout

from scraper import (
    DEFAULT_SEARCH_URL,
    _launch_persistent, _resolve_video_dir, _dismiss_cookies,
    _looks_blocked, _human_delay, _goto_with_retry,
    _JS_CARDS, _JS_DETAIL, _build_stage1,
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)-7s %(name)s: %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger("yad2.fetch_features")

MAX_LISTINGS = 10  # visit this many listings to collect a representative set

JS_ALL_CHIPS = r"""
() => {
  const chips = [];
  const sec = document.querySelector(
    "section[data-testid='whats-in-property-section-section']"
  );
  if (sec) {
    sec.querySelectorAll("li").forEach(li => {
      const cls = li.className || '';
      const t = (li.innerText || '').trim();
      if (t) chips.push({
        text: t,
        present: !cls.includes('in-property-item_disabled'),
        testid: li.getAttribute('data-testid') || '',
      });
    });
  }
  return chips;
}
"""


def _safe_close(pop):
    try:
        pop.close()
    except Exception:
        pass


def main() -> int:
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

    all_chips: list[dict] = []

    with sync_playwright() as p:
        ctx, channel = _launch_persistent(p, _resolve_video_dir())
        log.info("browser: %s", channel)
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.on("popup", lambda pop: _safe_close(pop))

        try:
            log.info("loading search results…")
            page.goto(DEFAULT_SEARCH_URL, wait_until="domcontentloaded")
            _human_delay(2, 4)
            _dismiss_cookies(page)

            try:
                page.wait_for_selector("a[href*='/realestate/item/']", timeout=20000)
            except PWTimeout:
                if _looks_blocked(page):
                    log.error("blocked on search page")
                    return 1

            cards = [_build_stage1(c) for c in page.evaluate(_JS_CARDS)]
            log.info("found %d cards on page 1", len(cards))
            todo = cards[:MAX_LISTINGS]

            for i, card in enumerate(todo, 1):
                lid = card["listing_id"]
                url = card["listing_url"]
                log.info("[%d/%d] visiting %s", i, len(todo), lid)

                try:
                    link = page.locator(f"a[href*='{lid}']").first
                    link.scroll_into_view_if_needed(timeout=8000)
                    try:
                        link.evaluate("el => el.setAttribute('target', '_self')")
                    except Exception:
                        pass
                    _human_delay(0.3, 0.8)
                    link.click(timeout=10000)
                    try:
                        page.wait_for_url("**/item/**", timeout=8000)
                    except PWTimeout:
                        if "/item/" not in page.url:
                            _goto_with_retry(page, url)
                except Exception as e:
                    log.warning("could not open %s: %s", lid, e)
                    continue

                # wait for the features section
                try:
                    page.wait_for_selector(
                        "section[data-testid='whats-in-property-section-section']",
                        timeout=20000,
                    )
                except PWTimeout:
                    log.warning("%s: features section not found", lid)

                _human_delay(0.5, 1.2)

                # poll until chips render (mirrors _extract_detail logic)
                for _ in range(6):
                    chips = page.evaluate(JS_ALL_CHIPS)
                    if chips:
                        break
                    _human_delay(0.5, 1.0)

                log.info("  → %d chips", len(chips))
                all_chips.extend(chips)

                _human_delay(0.5, 1.2)
                page.go_back(wait_until="domcontentloaded")
                try:
                    page.wait_for_selector("a[href*='/realestate/item/']", timeout=15000)
                except PWTimeout:
                    log.warning("results did not re-render after %s", lid)
                _human_delay(1.0, 2.5)

        finally:
            page.close()
            ctx.close()

    # deduplicate and count
    counter: Counter = Counter()
    testid_map: dict[str, str] = {}
    for c in all_chips:
        t = c["text"]
        counter[t] += 1
        if c.get("testid"):
            testid_map[t] = c["testid"]

    print("\n" + "=" * 60)
    print(f"ALL FEATURE CHIP TEXTS  (from {MAX_LISTINGS} listings)")
    print("=" * 60)
    for text, count in sorted(counter.items(), key=lambda x: -x[1]):
        tid = testid_map.get(text, "")
        print(f"  {text!r:<30}  seen={count}  testid={tid!r}")
    print("=" * 60)
    print(f"Total unique chip texts: {len(counter)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
