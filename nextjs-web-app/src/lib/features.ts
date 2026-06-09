/**
 * Hebrew amenity detection — ported from the scraper's `filters.py`
 * (FEATURE_COLUMNS / feature_flags). The `features` JSONB on each listing is a
 * flat array of Hebrew strings; an amenity is "present" when any array element
 * contains any of its synonym substrings (matching the Python semantics).
 *
 * Keep this in sync with filters.py FEATURE_COLUMNS if the scraper changes.
 */

export const FEATURE_COLUMNS = [
  { key: "elevator", label: "מעלית", syns: ["מעלית"] },
  { key: "parking", label: "חניה", syns: ["חניה", "חנייה", "חניון"] },
  { key: "ac", label: "מיזוג", syns: ["מיזוג", "מזגן", "מזגן טורנדו"] },
  { key: "balcony", label: "מרפסת", syns: ["מרפסת", "מרפסות"] },
  { key: "mamad", label: 'ממ"ד', syns: ['ממ"ד', "ממ״ד", "ממד"] },
  { key: "storage", label: "מחסן", syns: ["מחסן"] },
  { key: "furnished", label: "מרוהטת", syns: ["מרוהט", "מרוהטת"] },
  { key: "renovated", label: "משופצת", syns: ["משופץ", "משופצת"] },
  { key: "accessible", label: "גישה לנכים", syns: ["גישה לנכים", "לנכים"] },
  { key: "solarHeater", label: "דוד שמש", syns: ["דוד שמש"] },
  { key: "bars", label: "סורגים", syns: ["סורגים"] },
] as const;

export type AmenityKey = (typeof FEATURE_COLUMNS)[number]["key"];

const COLUMN_BY_KEY = new Map(FEATURE_COLUMNS.map((c) => [c.key, c]));

/** Synonyms for the first-class ממ"ד (safe room) filter. */
export const MAMAD_SYNONYMS = COLUMN_BY_KEY.get("mamad")!.syns;

/** Synonym substrings for a given amenity key (empty if unknown). */
export function synonymsFor(key: AmenityKey): readonly string[] {
  return COLUMN_BY_KEY.get(key)?.syns ?? [];
}

/** True iff any feature string contains any synonym substring. */
export function hasFeature(
  features: readonly string[],
  syns: readonly string[],
): boolean {
  return features.some((f) => syns.some((s) => (f ?? "").includes(s)));
}

/** Map every tracked amenity to a boolean for one listing's features. */
export function featureFlags(
  features: readonly string[],
): Record<AmenityKey, boolean> {
  const out = {} as Record<AmenityKey, boolean>;
  for (const { key, syns } of FEATURE_COLUMNS) {
    out[key] = hasFeature(features, syns);
  }
  return out;
}
