import { FeatureChips } from "@/components/listing-detail/feature-chips";
import { ListingMetaEditor } from "@/components/listing-detail/listing-meta-editor";
import { PriceSparkline } from "@/components/listing-detail/price-sparkline";
import {
  formatNumber,
  formatPrice,
  formatRooms,
  formatSqm,
} from "@/lib/format";
import type { Listing } from "@/lib/types";

export function ListingDetail({ listing }: { listing: Listing }) {
  const facts: Array<[string, string]> = [
    ["חדרים", formatRooms(listing.rooms)],
    ["שטח", formatSqm(listing.sqm)],
    ["קומה", listing.floor ?? "—"],
    ["סוג נכס", listing.propertyType ?? "—"],
    ["מעלית", listing.amenities.elevator ? "יש" : "אין"],
    ["נמצא בתאריך", listing.dateFound ?? "—"],
  ];

  return (
    <article className="space-y-5">
      <header className="space-y-1">
        <div className="text-2xl font-bold text-zinc-900">
          {formatPrice(listing.price)}
        </div>
        <div className="text-zinc-600">
          {[listing.neighborhood, listing.city].filter(Boolean).join(" · ") ||
            "—"}
        </div>
        {listing.address && (
          <div className="text-sm text-zinc-500">{listing.address}</div>
        )}
      </header>

      {listing.thumbnailUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- external Yad2 CDN; avoid next/image remote config
        <img
          src={listing.thumbnailUrl}
          alt={listing.address ?? "תמונת הנכס"}
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-56 w-full rounded-lg object-cover"
        />
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {facts.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <dt className="text-xs text-zinc-400">{k}</dt>
            <dd className="text-sm text-zinc-800">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-2">
        {listing.phone && (
          <a
            href={`tel:${listing.phone}`}
            className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700"
          >
            📞 {listing.phone}
          </a>
        )}
        {listing.listingUrl && (
          <a
            href={listing.listingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100"
          >
            צפייה ביד2 ↗
          </a>
        )}
        {listing.mapUrl && (
          <a
            href={listing.mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-zinc-300 px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-100"
          >
            🗺️ מפה ↗
          </a>
        )}
      </div>

      <ListingMetaEditor listing={listing} />

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-zinc-700">מאפיינים</h3>
        <FeatureChips listing={listing} />
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-zinc-700">היסטוריית מחירים</h3>
        <PriceSparkline history={listing.priceHistory} />
        {listing.priceHistory.length > 1 && (
          <ul className="text-xs text-zinc-500">
            {listing.priceHistory.map((h, i) => (
              <li key={`${h.date}-${i}`} className="flex justify-between">
                <span>{h.date}</span>
                <span className="tabular-nums">{formatPrice(h.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-zinc-400">
        נצפה לאחרונה: {listing.lastSeen ?? "—"} · מזהה {listing.listingId}
      </p>
    </article>
  );
}
