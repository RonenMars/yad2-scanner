"""
scraper.py — two-stage Yad2 scraping with patchright + pagination + evasion.

Stage 1 (list pages): collect listing_id, listing_url and list-level fields
(price, rooms, sqm, floor, address, neighborhood, city, property_type,
thumbnail) for every result across ALL pages.

Stage 2 (detail pages): for each listing_id NOT already in the DB, open the
listing and extract the full feature set. מרפסת / אמבטיה / חניה only exist on
the detail page, so the feature filter depends entirely on this stage.

--- SELECTORS (all validated against the LIVE site on 2026-06-07) ---
List card .... a[href*='/realestate/item/'] -> climb to <li>; fields by
               data-testid: price, ad-card-address / street-name,
               item-info-line-1st (type, neighborhood, city),
               item-info-line-2nd (rooms • floor • sqm), ad-card-image img.
Pagination ... data-testid='pagination-item-link' (page numbers) + &page=N.
Detail grid .. section[data-testid='whats-in-property-section-section'] li
               -- feature PRESENT iff the <li> class does NOT contain
               'in-property-item_disabled' (absent features are rendered but
               disabled; text/opacity are identical, so the class is the ONLY
               reliable signal — verified across 16 listings).
More details . data-testid$='-value' pairs; parking via 'parking-value'.
Description .. data-testid*='description' (owner free text).

--- FLAGGED ASSUMPTION / spec-vs-reality gap ---
Yad2 exposes NO structured "bathtub (אמבטיה)" field anywhere on the detail
page (only cookie-consent vendor names contain the word). חניה (parking) is a
COUNT row in more-details, not a grid chip. We therefore source each required
feature from where it really lives and synthesize canonical Hebrew tokens into
the `features` array so filters.py keeps the spec's synonym-AND semantics:
  מרפסת  <- grid balcony-item present (fallback: description)
  חניה   <- parking-value >= 1 / grid parking-item / description
  אמבטיה <- description mentions אמבט (Yad2 has no structured field)
"""

from __future__ import annotations

import glob
import logging
import math
import os
import random
import re
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass, field

from patchright.sync_api import sync_playwright, TimeoutError as PWTimeout

import filters

log = logging.getLogger("yad2.scraper")

PROJECT_DIR = os.path.dirname(os.path.abspath(__file__))

# Server-side filtering via the search URL (param names verified live):
#   area=N           geographic scope (8 = Modiin & surroundings)
#   price=min-max    ₪ range (from scan_settings in DB)
#   rooms=min-max    room count range (from scan_settings in DB)
#   balcony=1        מרפסת  (note: 'storage'/'storeroom' are NOT recognised)
#   shelter=1        ממ"ד
#   warehouse=1      מחסן
# Build with build_search_url(settings); see SCAN_SETTINGS_DEFAULTS for the
# hardcoded baseline used when the DB is unreachable.
# Because the search already guarantees these, filters.py does no extra
# amenity filtering (REQUIRED_FEATURES is empty) — see its header.
SEARCH_URL_BASE = "https://www.yad2.co.il/realestate/rent/center-and-sharon"

SCAN_SETTINGS_DEFAULTS = {
    "price_min": 6000,
    "price_max": 9000,
    "rooms_min": 4.0,
    "rooms_max": 5.0,
    "area": 8,
    "require_balcony": True,
    "require_shelter": True,
    "require_warehouse": True,
    "required_features": [],
    "quiet_start": "23:30",
    "quiet_end": "08:30",
    "scan_interval_minutes": 180,
}


def build_search_url(settings: dict) -> str:
    """Construct the Yad2 search URL from a settings dict (falls back to SCAN_SETTINGS_DEFAULTS)."""
    s = {**SCAN_SETTINGS_DEFAULTS, **settings}
    params = (f"?area={s['area']}"
              f"&price={s['price_min']}-{s['price_max']}"
              f"&rooms={s['rooms_min']:g}-{s['rooms_max']:g}")
    if s.get("require_balcony"):
        params += "&balcony=1"
    if s.get("require_shelter"):
        params += "&shelter=1"
    if s.get("require_warehouse"):
        params += "&warehouse=1"
    return SEARCH_URL_BASE + params


DEFAULT_SEARCH_URL = build_search_url(SCAN_SETTINGS_DEFAULTS)
BASE = "https://www.yad2.co.il"

# Stealth #1 (refined): set a CLEAN, CURRENT User-Agent. We must override,
# because in HEADLESS mode real Chrome reports "HeadlessChrome/<v>" — a literal
# bot tell that PerimeterX/ShieldSquare blocks on. We mirror the installed
# Chrome MAJOR version (149) so the UA stays consistent with the real TLS/JA3
# fingerprint of channel="chrome"; just bump CHROME_MAJOR when Chrome updates.
# (In headed mode the genuine UA is already clean, but a matching override is
#  harmless and keeps both modes identical.)
# The platform token is matched to the HOST OS — a Windows UA on a Mac/Linux box
# would itself be an inconsistency anti-bot systems can flag.
CHROME_MAJOR = 149


def _ua_platform() -> str:
    """The OS token Chrome puts in its User-Agent, matched to the host so the
    spoofed UA stays consistent with the real browser fingerprint. macOS is
    frozen at 10_15_7 (Chrome caps it there for privacy)."""
    if sys.platform.startswith("win"):
        return "Windows NT 10.0; Win64; x64"
    if sys.platform == "darwin":
        return "Macintosh; Intel Mac OS X 10_15_7"
    return "X11; Linux x86_64"


CHROME_UA = (
    f"Mozilla/5.0 ({_ua_platform()}) AppleWebKit/537.36 "
    f"(KHTML, like Gecko) Chrome/{CHROME_MAJOR}.0.0.0 Safari/537.36"
)

# Property-type tokens seen on Yad2 (longest first so multi-word types win).
PROPERTY_TYPES = [
    "דירת גן", "גג/ פנטהאוז", "דירת גג", "פנטהאוז", "דופלקס", "טריפלקס",
    "יחידת דיור", "בית פרטי", "קוטג'", "קוטג׳", "מרתף/פרטר", "מרתף",
    "סטודיו", "מגרש", "דירה",
]

# Cookie/consent dismissal candidates (Didomi + generic).
COOKIE_SELECTORS = [
    "#didomi-notice-agree-button",
    "button#onetrust-accept-btn-handler",
    "button:has-text('אישור')",
    "button:has-text('קבל')",
    "button:has-text('מאשר')",
]

# Markers that indicate a real block / challenge page (NOT just any Hebrew word).
BLOCK_MARKERS = [
    "just a moment", "attention required", "cf-chl", "px-captcha",
    "perimeterx", "/cdn-cgi/challenge", "are you human", "enable javascript",
]


@dataclass
class ScrapeResult:
    status: str = "ok"               # "ok" | "blocked" | "error"
    listings: list = field(default_factory=list)   # stage-1 dicts (+features for scraped details)
    pages_scraped: int = 0
    total_reported: int | None = None
    details_scraped: int = 0
    channel: str | None = None
    error: str | None = None


# --------------------------------------------------------------------------- #
# Browser helpers
# --------------------------------------------------------------------------- #
def _is_headed() -> bool:
    """Headed mode toggle. Default = headless (required for the unattended Task
    Scheduler job). Set YAD2_HEADED=1 to run with a visible window, which can
    reduce blocking against the toughest anti-bot challenges (real GPU/compositor
    + window focus), at the cost of needing an interactive desktop session."""
    return os.environ.get("YAD2_HEADED", "").lower() in ("1", "true", "yes", "on")


USER_DATA_DIR = os.path.join(PROJECT_DIR, ".user-data")


def _launch_persistent(p, video_dir: str | None):
    """Stealth #2: launch a PERSISTENT context (a real on-disk profile) instead
    of a fresh incognito one. Cookies — including Cloudflare's cf_clearance —
    survive between runs, so a challenge solved once keeps us cleared for hours.

    Stealth #1: no user_agent override for real Chrome/Edge (genuine UA).
    Stealth #3: no --no-sandbox (unnecessary here and a mild automation tell).

    Prefers system Chrome, then Edge, then bundled Chromium (last resort gets a
    realistic UA to hide its HeadlessChrome token). Headless unless YAD2_HEADED=1.
    """
    headless = not _is_headed()
    base = dict(
        headless=headless,
        user_agent=CHROME_UA,                  # clean UA — strips "HeadlessChrome"
        locale="he-IL",
        timezone_id="Asia/Jerusalem",
        viewport={"width": 1440, "height": 900},
        args=["--disable-blink-features=AutomationControlled"],
    )
    if video_dir:
        base["record_video_dir"] = video_dir
        base["record_video_size"] = {"width": 1440, "height": 900}
    attempts = [
        {"channel": "chrome"},
        {"channel": "msedge"},
        {},  # bundled chromium last resort
    ]
    last_err = None
    for opts in attempts:
        try:
            ctx = p.chromium.launch_persistent_context(
                USER_DATA_DIR, **base, **opts)
            name = opts.get("channel", "chromium")
            ctx.set_default_navigation_timeout(60000)
            log.info("launched persistent context channel=%s headless=%s", name, headless)
            return ctx, name
        except Exception as e:  # noqa: BLE001
            last_err = e
            log.warning("launch failed for %s: %s",
                        opts.get("channel", "chromium"), e)
    raise RuntimeError(f"could not launch any browser: {last_err}")


def _resolve_video_dir() -> str | None:
    """Where to record this run's video. Recording is ON by default — every run
    is captured into videos/run-<timestamp>/. Override the base dir with
    YAD2_RECORD_VIDEO=<dir>, or disable entirely with YAD2_RECORD_VIDEO=0/off/none.
    Returns the (created) per-run dir, or None if disabled."""
    val = os.environ.get("YAD2_RECORD_VIDEO")
    if val is not None and val.lower() in ("0", "off", "no", "none", "false", ""):
        return None
    base = val if val else os.path.join(PROJECT_DIR, "videos")
    run_dir = os.path.join(base, time.strftime("run-%Y%m%d-%H%M%S"))
    try:
        os.makedirs(run_dir, exist_ok=True)
    except Exception as e:  # noqa: BLE001
        log.warning("could not create video dir %s: %s", run_dir, e)
        return None
    return run_dir


def _prune_old_video_runs(base: str, keep: int) -> None:
    """Keep only the most recent `keep` run-* folders so the always-on recording
    can't fill the disk over time (the scheduler runs every 3h)."""
    try:
        runs = sorted(glob.glob(os.path.join(base, "run-*")))
        for old in runs[:-keep] if keep > 0 else []:
            shutil.rmtree(old, ignore_errors=True)
            log.info("pruned old video run %s", os.path.basename(old))
    except Exception as e:  # noqa: BLE001
        log.debug("video prune failed: %s", e)


def _human_delay(a: float, b: float):
    time.sleep(random.uniform(a, b))


def _find_ffmpeg() -> str | None:
    """Locate ffmpeg: PATH first, then well-known per-OS install dirs (PATH isn't
    always refreshed in non-interactive / scheduled sessions — Task Scheduler on
    Windows, cron/launchd on mac/linux)."""
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    if sys.platform.startswith("win"):
        local = os.environ.get("LOCALAPPDATA", "")
        if local:
            hits = glob.glob(os.path.join(
                local, "Microsoft", "WinGet", "Packages",
                "Gyan.FFmpeg*", "**", "ffmpeg.exe"), recursive=True)
            if hits:
                return hits[0]
        return None
    # macOS (Homebrew on Apple Silicon + Intel) and Linux (apt/yum/snap shims).
    for cand in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg",
                 "/usr/bin/ffmpeg", "/snap/bin/ffmpeg"):
        if os.path.exists(cand):
            return cand
    return None


def _video_duration(ffmpeg: str, path: str) -> float | None:
    """Clip length in seconds via ffprobe (sits next to ffmpeg). Derive the
    ffprobe path from ffmpeg's filename, case-insensitively (the winget shim is
    'ffmpeg.EXE')."""
    d, base = os.path.split(ffmpeg)
    ffprobe = os.path.join(d, re.sub(r"ffmpeg", "ffprobe", base, flags=re.IGNORECASE))
    try:
        out = subprocess.run(
            [ffprobe, "-v", "error", "-show_entries", "format=duration",
             "-of", "default=nw=1:nk=1", path],
            capture_output=True, text=True, timeout=30)
        return float(out.stdout.strip())
    except Exception:  # noqa: BLE001
        return None


def _fmt_dur(secs: float | None) -> str:
    if not secs:
        return "0s"
    s = int(round(secs))
    m, s = divmod(s, 60)
    return f"{m}m{s:02d}s" if m else f"{s}s"


def _convert_videos_to_mp4(video_dir: str, delete_webm: bool = True) -> None:
    """Convert every .webm Playwright wrote into a more common .mp4 (H.264), named
    <date-time>_<index>_<length> (e.g. 20260607-231805_01_2m14s.mp4) so each
    session is preserved with its date/time/length in the filename. No-op (leaves
    .webm) if ffmpeg is unavailable."""
    ffmpeg = _find_ffmpeg()
    webms = sorted(glob.glob(os.path.join(video_dir, "*.webm")))
    if not webms:
        return
    if not ffmpeg:
        log.warning("ffmpeg not found — leaving %s .webm file(s) unconverted in %s",
                    len(webms), video_dir)
        return
    stamp = os.path.basename(video_dir.rstrip("/\\")).replace("run-", "") or "session"
    for i, w in enumerate(webms, start=1):
        tmp = os.path.join(video_dir, f".tmp_{i:02d}.mp4")
        try:
            subprocess.run(
                [ffmpeg, "-y", "-i", w,
                 "-c:v", "libx264", "-preset", "fast",
                 "-pix_fmt", "yuv420p", "-movflags", "+faststart", tmp],
                check=True, capture_output=True)
            dur = _fmt_dur(_video_duration(ffmpeg, tmp))
            final = os.path.join(video_dir, f"{stamp}_{i:02d}_{dur}.mp4")
            os.replace(tmp, final)
            log.info("saved video %s", os.path.basename(final))
            if delete_webm:
                os.remove(w)
        except Exception as e:  # noqa: BLE001 — never fail the run over a video
            log.warning("ffmpeg convert failed for %s: %s", os.path.basename(w), e)
            try:
                if os.path.exists(tmp):
                    os.remove(tmp)
            except Exception:  # noqa: BLE001
                pass


def _dismiss_cookies(page):
    for sel in COOKIE_SELECTORS:
        try:
            el = page.query_selector(sel)
            if el and el.is_visible():
                el.click(timeout=3000)
                log.info("dismissed cookie banner via %s", sel)
                _human_delay(0.5, 1.2)
                return
        except Exception:  # noqa: BLE001
            continue


def _looks_blocked(page) -> bool:
    try:
        html = page.content().lower()
    except Exception:  # noqa: BLE001
        return False
    if any(m in html for m in BLOCK_MARKERS):
        # Only a block if the listing feed never rendered.
        if page.query_selector("a[href*='/realestate/item/']") is None:
            log.debug("block detected: marker found and no listing feed present")
            return True
    log.debug("block check: no block markers / listing feed present")
    return False


def _scroll_through(page, step: int = 700) -> None:
    """Scroll top->bottom in human-sized steps (loads lazy content AND makes the
    recorded video show movement), then ease back to the top."""
    try:
        height = page.evaluate("() => document.body.scrollHeight") or 0
        y = 0
        while y < height:
            page.evaluate("(y) => window.scrollTo({top: y, behavior: 'smooth'})", y)
            _human_delay(0.3, 0.7)
            y += step
            new_h = page.evaluate("() => document.body.scrollHeight") or height
            if new_h > height:
                height = new_h  # lazy content grew the page
        page.evaluate("() => window.scrollTo({top: 0, behavior: 'smooth'})")
        _human_delay(0.6, 1.2)
    except Exception as e:  # noqa: BLE001 — scrolling is best-effort
        log.debug("scroll failed: %s", e)


# First visible listing id — used to detect that a pagination click landed on a
# genuinely new page (Yad2 paginates in-place, so we can't rely on a reload).
_JS_FIRST_ID = r"""
() => {
  const a = document.querySelector("a[href*='/realestate/item/']");
  if (!a) return null;
  const m = (a.getAttribute('href') || '').split('?')[0]
            .match(/\/item\/[^/]+\/([^/?#]+)$/);
  return m ? m[1] : null;
}
"""


def _click_next_page(page, next_no: int) -> bool:
    """Click the numbered pagination control for `next_no` (a real click, so it
    shows in the video and is more human-like). Returns False if the link isn't
    found or the click fails, so the caller can fall back to URL navigation."""
    try:
        before = page.evaluate(_JS_FIRST_ID)
        links = page.locator("[data-testid='pagination-item-link']")
        n = links.count()
        target = None
        for i in range(n):
            el = links.nth(i)
            try:
                if (el.inner_text() or "").strip() == str(next_no):
                    target = el
                    break
            except Exception:  # noqa: BLE001
                continue
        if target is None:
            log.info("no pagination link for page %s — will fall back to URL", next_no)
            return False
        target.scroll_into_view_if_needed(timeout=5000)
        _human_delay(0.5, 1.2)
        target.click(timeout=8000)
    except Exception as e:  # noqa: BLE001
        log.warning("pagination click to %s failed: %s", next_no, e)
        return False
    # Wait for the feed to actually change (new first-listing id).
    for _ in range(40):  # up to ~20s
        try:
            now = page.evaluate(_JS_FIRST_ID)
        except Exception:  # noqa: BLE001
            now = before
        if now and now != before:
            return True
        time.sleep(0.5)
    log.info("page %s: feed did not visibly change after click", next_no)
    return True  # proceed anyway; dedup handles repeats


# --------------------------------------------------------------------------- #
# Parsing helpers (pure functions -> easy to reason about)
# --------------------------------------------------------------------------- #
def _to_int(s) -> int | None:
    if not s:
        return None
    digits = re.sub(r"[^\d]", "", str(s))
    return int(digits) if digits else None


def _parse_info_line2(text: str) -> dict:
    """e.g. '4 חדרים • קומה 2 • 126 מ\"ר' -> rooms/floor/sqm."""
    out = {"rooms": None, "floor": None, "sqm": None}
    if not text:
        return out
    m = re.search(r"([\d]+(?:\.\d+)?)\s*חדר", text)
    if m:
        out["rooms"] = float(m.group(1))
    if "קרקע" in text:
        out["floor"] = "קרקע"
    else:
        m = re.search(r"קומה\s*(\d+)", text)
        if m:
            out["floor"] = m.group(1)
    m = re.search(r"(\d+)\s*מ", text)  # '126 מ"ר'
    if m:
        out["sqm"] = int(m.group(1))
    return out


def _parse_info_line1(text: str) -> dict:
    """e.g. 'דירה, המגינים, מודיעין מכבים רעות' -> type/neighborhood/city."""
    out = {"property_type": None, "neighborhood": None, "city": None}
    if not text:
        return out
    parts = [p.strip() for p in text.split(",") if p.strip()]
    # property type
    for ptype in PROPERTY_TYPES:
        for i, part in enumerate(parts):
            if part.startswith(ptype) or part == ptype:
                out["property_type"] = ptype
                parts.pop(i)
                break
        if out["property_type"]:
            break
    if parts:
        out["city"] = parts[-1]
    if len(parts) >= 2:
        out["neighborhood"] = parts[-2]
    elif len(parts) == 1 and out["city"] != parts[0]:
        out["neighborhood"] = parts[0]
    return out


# JS extractors (run in page context) ---------------------------------------- #
_JS_CARDS = r"""
() => {
  const seen = new Set();
  const cards = [];
  document.querySelectorAll("a[href*='/realestate/item/']").forEach(a => {
    const raw = a.getAttribute('href') || '';
    const href = raw.split('?')[0];
    const m = href.match(/\/item\/[^/]+\/([^/?#]+)$/);
    if (!m) return;
    const id = m[1];
    if (seen.has(id)) return;
    seen.add(id);
    let card = a;
    for (let i = 0; i < 6 && card.parentElement; i++) {
      card = card.parentElement;
      if (card.tagName === 'LI') break;
    }
    const q = s => { const e = card.querySelector(s); return e ? e.innerText.trim() : null; };
    const img = card.querySelector("[data-testid='ad-card-image'] img, img");
    const thumb = img ? (img.getAttribute('src') || img.getAttribute('data-src')) : null;
    cards.push({
      id,
      url: location.origin + href,
      price: q("[data-testid='price']"),
      address: q("[data-testid='ad-card-address']") || q("[data-testid='street-name']"),
      above: q("[data-testid='ad-card-above-price']"),
      line1: q("[data-testid='item-info-line-1st']"),
      line2: q("[data-testid='item-info-line-2nd']"),
      thumb: thumb,
    });
  });
  return cards;
}
"""

_JS_DETAIL = r"""
() => {
  const grid = [];
  const sec = document.querySelector("section[data-testid='whats-in-property-section-section']");
  if (sec) {
    sec.querySelectorAll("li").forEach(li => {
      const cls = li.className || '';
      const t = (li.innerText || '').trim();
      if (t) grid.push({ text: t, present: !cls.includes('in-property-item_disabled'),
                         testid: li.getAttribute('data-testid') });
    });
  }
  const md = {};
  document.querySelectorAll("[data-testid$='-value']").forEach(e => {
    md[e.getAttribute('data-testid')] = (e.innerText || '').trim();
  });
  const d = document.querySelector("[data-testid*='description']");
  const description = d ? d.innerText.trim() : '';
  const bd = document.querySelector("[data-testid='building-details']");
  const bdText = bd ? bd.innerText.trim() : '';

  // Gallery images: scoped to section[data-testid='item-gallery-section'] so we
  // only pick up the listing's own photos and not agency/recommended-listings images
  // elsewhere on the page (validated 2026-06-15 — that section holds exactly the
  // main gallery grid).
  const seen = new Set();
  const images = [];
  const gallerySec = document.querySelector("section[data-testid='item-gallery-section']");
  (gallerySec ? gallerySec.querySelectorAll('img') : []).forEach(img => {
    for (const attr of ['src', 'data-src', 'data-lazy-src']) {
      const url = img.getAttribute(attr);
      if (!url || url.startsWith('data:')) continue;
      if (url.includes('.svg')) continue;
      if (seen.has(url)) continue;
      seen.add(url);
      images.push(url);
      break;
    }
  });

  return { grid, md, description, title: document.title, bdText, images };
}
"""

# Synonyms for deriving the canonical required tokens.
_PARKING_WORDS = ["חניה", "חנייה", "חניון"]
_BALCONY_WORDS = ["מרפסת", "מרפסות"]
_BATH_WORDS = ["אמבטיה", "אמבט"]


def _derive_features(grid: list, md: dict, description: str) -> list:
    """Build the Hebrew `features` array filters.py consumes. Starts from the
    present grid chips, then synthesizes canonical tokens for the three required
    features from wherever Yad2 actually exposes them."""
    features = [g["text"] for g in grid if g.get("present")]
    grid_texts = " ".join(features)
    desc = description or ""

    log.debug("feature derivation: grid_present=%s parking_value=%s desc_len=%d",
              features[:], md.get("parking-value"), len(desc))

    # --- מרפסת (balcony): grid is authoritative; description only as fallback
    balcony_in_grid = any(g.get("testid") == "balcony-item" for g in grid)
    if not any(w in grid_texts for w in _BALCONY_WORDS):
        if not balcony_in_grid and any(w in desc for w in _BALCONY_WORDS):
            features.append("מרפסת")
            log.debug("מרפסת added from description (not in grid)")

    # --- חניה (parking): parking-value count, else grid chip, else description
    parking_count = _to_int(md.get("parking-value")) or 0
    parking_chip = any(g.get("present") and ("חני" in (g.get("text") or "")
                       or g.get("testid") == "parking-item") for g in grid)
    if (parking_count >= 1 or parking_chip
            or any(w in desc for w in _PARKING_WORDS)):
        if not any("חני" in f for f in features):
            features.append("חניה")
            log.debug("חניה added: count=%d chip=%s desc=%s",
                      parking_count, parking_chip,
                      any(w in desc for w in _PARKING_WORDS))

    # --- אמבטיה (bathtub): Yad2 has no structured field; description only.
    #     'אמבט' matches bath/bathtub but NOT 'מקלחת' (shower).
    if not any("אמבט" in f for f in features):
        if any(w in desc for w in _BATH_WORDS):
            features.append("אמבטיה")
            log.debug("אמבטיה added from description")

    log.debug("final features: %s", features)
    return features


# --------------------------------------------------------------------------- #
# Stage 1 — list pages
# --------------------------------------------------------------------------- #
def _read_total(page) -> int | None:
    try:
        txt = page.content()
    except Exception:  # noqa: BLE001
        return None
    m = re.search(r"(\d[\d,]*)\s*תוצאות", txt)
    return _to_int(m.group(1)) if m else None


def _read_page_count(page, total: int | None) -> int:
    # Prefer the pagination control if present.
    try:
        nums = page.eval_on_selector_all(
            "[data-testid='pagination-item-link']",
            "els => els.map(e => parseInt(e.innerText)).filter(n => !isNaN(n))",
        )
        if nums:
            return max(nums)
    except Exception:  # noqa: BLE001
        pass
    if total:
        return max(1, math.ceil(total / 40))  # Yad2 shows ~40 results/page
    return 1


def _page_url(base_url: str, page_no: int) -> str:
    if page_no <= 1:
        return base_url
    sep = "&" if "?" in base_url else "?"
    return f"{base_url}{sep}page={page_no}"


def _scrape_list_pages(ctx, search_url: str, result: ScrapeResult) -> dict:
    """Returns {listing_id: stage1_dict} across all pages."""
    page = ctx.new_page()
    collected: dict[str, dict] = {}
    t_s1 = time.time()

    log.debug("stage 1: navigating to search URL")
    page.goto(search_url, wait_until="domcontentloaded")
    _human_delay(2, 4)
    _dismiss_cookies(page)
    try:
        page.wait_for_selector("a[href*='/realestate/item/']", timeout=20000)
    except PWTimeout:
        if _looks_blocked(page):
            log.debug("stage 1: blocked on initial load")
            result.status = "blocked"
            return collected

    total = _read_total(page)
    result.total_reported = total
    page_count = _read_page_count(page, total)
    log.info("list: total=%s pages=%s", total, page_count)
    log.debug("stage 1: %.1fs to load first page, found total=%s pages=%s",
              time.time() - t_s1, total, page_count)

    for page_no in range(1, page_count + 1):
        if page_no > 1:
            # Prefer a real click on the pagination control (visible in the
            # recording + more human-like); fall back to URL nav if it fails.
            if not _click_next_page(page, page_no):
                url = _page_url(search_url, page_no)
                if not _goto_with_retry(page, url):
                    log.warning("page %s failed twice -> skipping", page_no)
                    continue
            _human_delay(3, 6)
            _dismiss_cookies(page)
            try:
                page.wait_for_selector("a[href*='/realestate/item/']", timeout=20000)
            except PWTimeout:
                log.warning("page %s: no listings rendered -> skipping", page_no)
                continue

        # Scroll the results so lazy content loads and the video shows movement.
        _scroll_through(page)
        cards = page.evaluate(_JS_CARDS)
        new_on_page = 0
        for c in cards:
            lid = c["id"]
            if lid in collected:
                log.debug("page %s: duplicate card %s — skipping", page_no, lid)
                continue
            stage1 = _build_stage1(c)
            collected[lid] = stage1
            new_on_page += 1
            log.debug("page %s: collected id=%s price=%s rooms=%s city=%s addr=%s",
                      page_no, lid, c.get("price"), stage1.get("rooms"),
                      stage1.get("city"), stage1.get("address"))
        result.pages_scraped += 1
        log.info("page %s: %s cards (%s new)", page_no, len(cards), new_on_page)
        _human_delay(2, 5)

    log.debug("stage 1 complete: %.1fs, %d total listings collected across %d pages",
              time.time() - t_s1, len(collected), result.pages_scraped)
    return collected


def _goto_with_retry(page, url: str) -> bool:
    for attempt in (1, 2):
        try:
            page.goto(url, wait_until="domcontentloaded")
            return True
        except Exception as e:  # noqa: BLE001
            log.warning("goto %s attempt %s failed: %s", url, attempt, e)
            _human_delay(3, 6)
    return False


def _build_stage1(card: dict) -> dict:
    line1 = _parse_info_line1(card.get("line1") or "")
    line2 = _parse_info_line2(card.get("line2") or "")
    return {
        "listing_id": card["id"],
        "listing_url": card["url"],
        "price": _to_int(card.get("price")),
        "address": card.get("address") or card.get("above"),
        "neighborhood": line1["neighborhood"],
        "city": line1["city"],
        "property_type": line1["property_type"],
        "rooms": line2["rooms"],
        "floor": line2["floor"],
        "sqm": line2["sqm"],
        "thumbnail_url": card.get("thumb"),
        "features": [],          # filled in stage 2 for new listings
        "_detail_scraped": False,
    }


# --------------------------------------------------------------------------- #
# Stage 2 — detail pages (new listings only)
# --------------------------------------------------------------------------- #
def _scrape_detail(ctx, listing: dict) -> bool:
    lid = listing["listing_id"]
    page = ctx.new_page()
    t_detail = time.time()
    log.debug("detail scrape start: id=%s url=%s", lid, listing["listing_url"])
    try:
        if not _goto_with_retry(page, listing["listing_url"]):
            log.debug("detail scrape failed: id=%s could not navigate", lid)
            return False
        _human_delay(2, 4)
        _dismiss_cookies(page)
        try:
            page.wait_for_selector(
                "section[data-testid='whats-in-property-section-section'],"
                "[data-testid='more-details-section-section']",
                timeout=20000,
            )
        except PWTimeout:
            if _looks_blocked(page):
                log.warning("detail %s appears blocked", lid)
                return False
            log.debug("detail %s: timeout waiting for feature section (continuing anyway)", lid)
        data = page.evaluate(_JS_DETAIL)
        log.debug("detail %s: grid_items=%d md_keys=%s desc_len=%d",
                  lid, len(data.get("grid") or []),
                  list((data.get("md") or {}).keys()), len(data.get("description") or ""))
        listing["features"] = _derive_features(
            data["grid"], data["md"], data["description"])
        listing["images"] = data.get("images") or []
        listing["_detail_scraped"] = True

        # Enrich list-level fields from the cleaner detail page when missing.
        md = data["md"]
        title = data.get("title") or ""
        title_main = title.split("|")[0].strip()
        t1 = _parse_info_line1(title_main)
        if not listing.get("property_type"):
            listing["property_type"] = t1["property_type"]
        if not listing.get("neighborhood"):
            listing["neighborhood"] = t1["neighborhood"]
        if not listing.get("city"):
            listing["city"] = t1["city"]
        if not listing.get("sqm"):
            listing["sqm"] = _to_int(md.get("square-meter-build-value"))
        # Unit floor lives in building-details (e.g. 'קומה2/2' or 'קרקע').
        if not listing.get("floor"):
            bd = data.get("bdText") or ""
            if "קרקע" in bd:
                listing["floor"] = "קרקע"
            else:
                m = re.search(r"קומה\s*(\d+)", bd)
                if m:
                    listing["floor"] = m.group(1)

        # Map link: prefer embedded coordinates, else fall back to the address.
        lat = lon = None
        try:
            mc = re.search(r'"lat"\s*:\s*([\d.]+)\s*,\s*"lon"\s*:\s*([\d.]+)',
                           page.content())
            if mc:
                lat, lon = mc.group(1), mc.group(2)
        except Exception:  # noqa: BLE001
            pass
        listing["map_url"] = filters.build_map_url(
            lat, lon, listing.get("address"), listing.get("city"))

        # Phone is behind a "show number" button that is bot-protected and tends
        # to hang, so extraction is OPT-IN (YAD2_FETCH_PHONE=1) and best-effort.
        listing["phone"] = (_try_phone(page)
                            if os.environ.get("YAD2_FETCH_PHONE", "").lower()
                            in ("1", "true", "yes") else None)
        log.debug("detail scrape done: id=%s elapsed=%.1fs features=%s floor=%s city=%s",
                  lid, time.time() - t_detail, listing.get("features"),
                  listing.get("floor"), listing.get("city"))
        return True
    finally:
        page.close()


def _try_phone(page) -> str | None:
    """Best-effort, hard-timeouted reveal of the listing phone. Returns the number
    or None (Yad2 bot-protects this, so None is the common, expected result)."""
    try:
        btn = None
        for e in page.query_selector_all("button, [role='button'], a"):
            try:
                t = re.sub(r"\s+", " ", (e.inner_text() or "")).strip()
            except Exception:  # noqa: BLE001
                continue
            if "טלפון" in t and ("הצג" in t or "מספר" in t) and len(t) < 30:
                btn = e
                break
        if not btn:
            return None
        btn.click(timeout=5000)
        page.wait_for_timeout(3000)
        # Only bounded lookups (no page.content() — that hangs when Yad2 throws up
        # its bot wall after the reveal click).
        tel = page.query_selector("a[href^='tel:']")
        if tel:
            return (tel.get_attribute("href") or "").replace("tel:", "").strip()
        el = page.query_selector("[data-testid*='phone'], [class*='phone']")
        if el:
            t = (el.inner_text() or "").strip()
            m = re.search(r"0\d{1,2}[- ]?\d{3}[- ]?\d{4}", t)
            if m:
                return m.group()
        return None
    except Exception as e:  # noqa: BLE001 — never let the phone hang/break a scrape
        log.debug("phone fetch failed: %s", e)
        return None


# --------------------------------------------------------------------------- #
# Public entry point
# --------------------------------------------------------------------------- #
def run_scrape(known_ids: set | None = None,
               search_url: str = DEFAULT_SEARCH_URL,
               detail_limit: int | None = None) -> ScrapeResult:
    """Run both stages. `known_ids` are listing_ids already in the DB (skipped
    in stage 2). `detail_limit` caps stage-2 detail fetches (used by --dry-run
    to keep request volume low). Never raises — blocks/errors are returned as
    a status so the caller can alert + exit cleanly."""
    known_ids = known_ids or set()
    result = ScrapeResult()
    video_dir = _resolve_video_dir()  # always-on recording (unless disabled)
    t_run = time.time()
    log.debug("run_scrape start: known_ids=%d detail_limit=%s video_dir=%s",
              len(known_ids), detail_limit, video_dir)

    try:
        with sync_playwright() as p:
            ctx, channel = _launch_persistent(p, video_dir)
            result.channel = channel
            try:
                # Stage 1 with one block-retry (genuine UA + persistent profile;
                # no UA rotation needed). The cf_clearance cookie persists, so a
                # retry after a wait usually succeeds.
                collected = {}
                for attempt in (1, 2):
                    log.debug("stage 1 attempt %d", attempt)
                    result.status = "ok"
                    result.pages_scraped = 0
                    collected = _scrape_list_pages(ctx, search_url, result)
                    if result.status != "blocked" and collected:
                        break
                    if result.status == "blocked" and attempt == 1:
                        log.warning("blocked on stage 1 — waiting 60s, retry")
                        time.sleep(60)
                    else:
                        break

                if result.status == "blocked":
                    log.debug("returning early: stage 1 blocked after retries")
                    return result

                listings = list(collected.values())
                result.listings = listings
                log.debug("stage 1 finished: %d listings, %d new (not in known_ids)",
                          len(listings),
                          sum(1 for x in listings if x["listing_id"] not in known_ids))

                # Stage 2 — only NEW listing_ids.
                new = [x for x in listings if x["listing_id"] not in known_ids]
                if detail_limit is not None:
                    new = new[:detail_limit]
                log.info("stage 2: %s new listings to detail-scrape", len(new))
                detail_failures = 0
                for i, listing in enumerate(new, start=1):
                    ok = _scrape_detail(ctx, listing)
                    if ok:
                        result.details_scraped += 1
                        detail_failures = 0
                    else:
                        detail_failures += 1
                        log.debug("detail %s/%s %s FAILED (consecutive_failures=%d)",
                                  i, len(new), listing["listing_id"], detail_failures)
                        # block during details: stop early, keep what we have
                        if _looks_blocked_count(result):
                            log.warning("repeated detail failures — stopping stage 2")
                            break
                    log.info("detail %s/%s %s -> %s features",
                             i, len(new), listing["listing_id"],
                             len(listing["features"]))
                    _human_delay(5, 10)
                log.debug("stage 2 finished: %d/%d scraped successfully",
                          result.details_scraped, len(new))
                return result
            finally:
                ctx.close()
    except Exception as e:  # noqa: BLE001 — never crash the run
        log.exception("scrape failed")
        result.status = "error"
        result.error = str(e)
        return result
    finally:
        log.debug("run_scrape total elapsed: %.1fs", time.time() - t_run)
        # Transcode this run's .webm files to .mp4 now that the browser is closed
        # and the files are flushed, then prune old runs so disk use is bounded.
        if video_dir:
            _convert_videos_to_mp4(video_dir)
            # Preserve every session by default; only prune if YAD2_VIDEO_KEEP set.
            keep = _to_int(os.environ.get("YAD2_VIDEO_KEEP"))
            if keep:
                _prune_old_video_runs(os.path.dirname(video_dir), keep)


def _looks_blocked_count(result: ScrapeResult) -> bool:
    # Heuristic placeholder kept simple: we do not aggressively bail; callers
    # treat status. Returns False so a single failed detail just gets skipped.
    return False
