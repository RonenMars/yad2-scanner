"""
filters.py — detail-page feature filtering.

Keep only listings whose detail-page `features` contain ALL required features,
using synonym / partial matching. ממ"ד is already enforced server-side by the
URL (shelter=1), so it is not re-checked here.

REQUIRED_FEATURES is intentionally a module-level constant so it is trivial to
relax. See the scraper's header note: Yad2 exposes no structured bathtub field,
so אמבטיה is derived from the listing description; if that proves too strict in
practice, drop "אמבטיה" from REQUIRED_FEATURES below.
"""

from __future__ import annotations

import re
from urllib.parse import quote_plus

# Each required feature maps to the set of substrings that satisfy it.
FEATURE_SYNONYMS = {
    "מרפסת": ("מרפסת", "מרפסות"),
    "אמבטיה": ("אמבטיה", "אמבט"),
    "חניה": ("חניה", "חנייה", "חניון"),
    "ממ\"ד": ("ממ\"ד", "ממ״ד", "ממד"),
    "מחסן": ("מחסן",),
}

# Filtering is now done SERVER-SIDE via the search URL (price, rooms, מרפסת,
# ממ"ד, מחסן — see scraper.DEFAULT_SEARCH_URL), so every returned listing already
# matches. We therefore require NOTHING extra here, to avoid false negatives from
# an occasional missed feature-extraction. To re-add a client-side guard, list
# tokens here (synonyms above), e.g. ("מרפסת", "ממ\"ד", "מחסן").
REQUIRED_FEATURES = ()


def _has_feature(features, synonyms) -> bool:
    return any(any(s in (f or "") for s in synonyms) for f in features)


def matches(features, required=REQUIRED_FEATURES) -> bool:
    """True iff `features` satisfies every required feature (synonym-aware)."""
    return all(_has_feature(features, FEATURE_SYNONYMS[req]) for req in required)


def missing_features(features, required=REQUIRED_FEATURES) -> list:
    """Required features NOT satisfied — handy for dry-run reporting."""
    return [req for req in required
            if not _has_feature(features, FEATURE_SYNONYMS[req])]


# Features surfaced as ✅/❌ comparison columns (the Google Sheet uses the Hebrew
# label as the column header; Neon uses the ascii key). Order = column order.
YES, NO = "✅", "❌"
FEATURE_COLUMNS = [
    ("מעלית",      "feat_elevator",   ("מעלית",)),
    ("חניה",       "feat_parking",    ("חניה", "חנייה", "חניון")),
    ("מיזוג",      "feat_ac",         ("מיזוג", "מזגן", "מזגן טורנדו")),
    ("מרפסת",      "feat_balcony",    ("מרפסת", "מרפסות")),
    ('ממ"ד',       "feat_shelter",    ('ממ"ד', "ממ״ד", "ממד")),
    ("מחסן",       "feat_storage",    ("מחסן",)),
    ("מרוהטת",     "feat_furnished",  ("מרוהט", "מרוהטת")),
    ("משופצת",     "feat_renovated",  ("משופץ", "משופצת")),
    ("גישה לנכים", "feat_accessible", ("גישה לנכים", "לנכים")),
    ("דוד שמש",    "feat_solar_heater", ("דוד שמש",)),
    ("סורגים",     "feat_bars",       ("סורגים",)),
]
FEATURE_LABELS = [label for label, _key, _syn in FEATURE_COLUMNS]
FEATURE_KEYS = [key for _label, key, _syn in FEATURE_COLUMNS]
ELEVATOR_WORDS = ("מעלית",)


def floor_number(floor) -> int | None:
    """Normalise a floor value to an int. קרקע -> 0; 'קומה 5'/'5' -> 5; else None."""
    if floor is None:
        return None
    s = str(floor)
    if "קרקע" in s:
        return 0
    m = re.search(r"\d+", s)
    return int(m.group()) if m else None


def has_elevator(features) -> bool:
    return any(any(w in (f or "") for w in ELEVATOR_WORDS) for f in (features or []))


def elevator_status(floor, features) -> str:
    """Elevator as an emoji, always (no floor condition): ✅ if present else ❌."""
    return YES if has_elevator(features) else NO


def feature_flags(features, by: str = "key") -> dict:
    """Map each tracked feature to ✅/❌. by='key' -> ascii keys (e.g. for Neon);
    by='label' -> Hebrew labels (e.g. for Sheet headers)."""
    feats = features or []
    out = {}
    for label, key, syns in FEATURE_COLUMNS:
        present = any(any(s in (f or "") for s in syns) for f in feats)
        out[key if by == "key" else label] = YES if present else NO
    return out


def build_map_url(lat=None, lon=None, address=None, city=None) -> str | None:
    """Google Maps link — by coordinates when available, else by address text
    (Maps URLs scheme; no API key needed)."""
    if lat and lon:
        return f"https://www.google.com/maps/search/?api=1&query={lat},{lon}"
    parts = [p for p in (address, city) if p]
    if parts:
        return ("https://www.google.com/maps/search/?api=1&query="
                + quote_plus(", ".join(parts)))
    return None


def filter_listings(listings, required=REQUIRED_FEATURES) -> list:
    """Return only the listings whose features satisfy all required features.
    Listings without a completed detail scrape are excluded (we cannot confirm
    their features)."""
    out = []
    for x in listings:
        if not x.get("_detail_scraped"):
            continue
        if matches(x.get("features", []), required):
            out.append(x)
    return out
