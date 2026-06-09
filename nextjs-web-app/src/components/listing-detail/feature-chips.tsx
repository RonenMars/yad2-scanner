import { FEATURE_COLUMNS } from "@/lib/features";
import type { Listing } from "@/lib/types";

/** ✅/❌ chips for every tracked amenity, plus any extra raw feature strings. */
export const FeatureChips = ({ listing }: { listing: Listing }) => {
  const tracked = new Set(
    FEATURE_COLUMNS.flatMap((c) => c.syns),
  );
  const extras = listing.features.filter(
    (f) => ![...tracked].some((s) => f.includes(s)),
  );

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {FEATURE_COLUMNS.map((c) => {
          const on = listing.amenities[c.key];
          return (
            <div
              className={`flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm ${
                on
                  ? "border-emerald-800 bg-emerald-950/50 text-emerald-400"
                  : "border-border bg-surface-raised text-faint"
              }`}
              key={c.key}
            >
              <span>{on ? "✅" : "❌"}</span>
              {c.label}
            </div>
          );
        })}
      </div>
      {extras.length > 0 ? <div className="flex flex-wrap gap-1.5">
          {extras.map((f) => (
            <span
              className="rounded-full bg-surface-raised px-2.5 py-1 text-xs text-muted"
              key={f}
            >
              {f}
            </span>
          ))}
        </div> : null}
    </div>
  );
}
