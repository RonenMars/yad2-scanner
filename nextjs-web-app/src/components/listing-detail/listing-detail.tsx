import { FeatureChips } from "@/components/listing-detail/feature-chips";
import { ListingMetaEditor } from "@/components/listing-detail/listing-meta-editor";
import { PriceSparkline } from "@/components/listing-detail/price-sparkline";
import { formatPrice, formatRooms, formatSqm } from "@/lib/format";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

export function ListingDetail({ listing }: { listing: Listing }) {
  const facts: Array<[string, string]> = [
    [HE.detail.rooms, formatRooms(listing.rooms)],
    [HE.detail.area, formatSqm(listing.sqm)],
    [HE.detail.floor, listing.floor ?? "—"],
    [HE.detail.propertyType, listing.propertyType ?? "—"],
    [HE.detail.elevator, listing.amenities.elevator ? HE.detail.yes : HE.detail.no],
    [HE.detail.foundDate, listing.dateFound ?? "—"],
  ];

  return (
    <article className="space-y-5">
      <header className="space-y-1">
        <div className="text-2xl font-bold text-foreground">
          {formatPrice(listing.price)}
        </div>
        <div className="text-muted">
          {[listing.neighborhood, listing.city].filter(Boolean).join(` ${HE.detail.separator} `) ||
            "—"}
        </div>
        {listing.address && (
          <div className="text-sm text-muted">{listing.address}</div>
        )}
      </header>

      {listing.thumbnailUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- external Yad2 CDN; avoid next/image remote config
        <img
          src={listing.thumbnailUrl}
          alt={listing.address ?? HE.detail.propertyPhoto}
          referrerPolicy="no-referrer"
          loading="lazy"
          className="h-56 w-full rounded-lg object-cover"
        />
      )}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {facts.map(([k, v]) => (
          <div key={k} className="flex flex-col">
            <dt className="text-xs text-faint">{k}</dt>
            <dd className="text-sm text-foreground">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-2">
        {listing.phone && (
          <a
            href={`tel:${listing.phone}`}
            className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover transition-colors"
          >
            📞 {listing.phone}
          </a>
        )}
        {listing.listingUrl && (
          <a
            href={listing.listingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-border px-3 py-2 text-sm text-muted hover:bg-surface-raised transition-colors"
          >
            {HE.detail.viewOnYad2}
          </a>
        )}
        {listing.mapUrl && (
          <a
            href={listing.mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-md border border-border px-3 py-2 text-sm text-muted hover:bg-surface-raised transition-colors"
          >
            {HE.detail.viewMap}
          </a>
        )}
      </div>

      <ListingMetaEditor listing={listing} />

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-muted">{HE.detail.features}</h3>
        <FeatureChips listing={listing} />
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-muted">{HE.detail.priceHistory}</h3>
        <PriceSparkline history={listing.priceHistory} />
        {listing.priceHistory.length > 1 && (
          <ul className="text-xs text-muted">
            {listing.priceHistory.map((h, i) => (
              <li key={`${h.date}-${i}`} className="flex justify-between">
                <span>{h.date}</span>
                <span className="tabular-nums">{formatPrice(h.price)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs text-faint">
        {HE.detail.lastSeenPrefix} {listing.lastSeen ?? "—"} {HE.detail.separator} {HE.detail.idLabel} {listing.listingId}
      </p>
    </article>
  );
}
