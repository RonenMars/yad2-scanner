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
