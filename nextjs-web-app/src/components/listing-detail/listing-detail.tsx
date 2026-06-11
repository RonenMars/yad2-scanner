import Image from "next/image";

import { FeatureChips } from "@/components/listing-detail/feature-chips";
import { ListingMetaEditor } from "@/components/listing-detail/listing-meta-editor";
import { PriceSparkline } from "@/components/listing-detail/price-sparkline";
import { ListingActionLinks } from "@/components/listings/listing-action-links";
import { formatPrice, formatRooms, formatSqm } from "@/lib/format";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

export const ListingDetail = ({ listing }: { listing: Listing }) => {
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
      {listing.removedAt ? (
        <div className="rounded-md border border-red-900 bg-red-950/50 px-3 py-2 text-sm text-red-400">
          {HE.detail.removedBanner(listing.removedAt.slice(0, 10))}
        </div>
      ) : null}
      <header className="space-y-1">
        <div className="text-2xl font-bold text-foreground">
          {formatPrice(listing.price)}
        </div>
        <div className="text-muted">
          {[listing.neighborhood, listing.city].filter(Boolean).join(` ${HE.detail.separator} `) ||
            "—"}
        </div>
        {listing.address ? <div className="text-sm text-muted">{listing.address}</div> : null}
      </header>

      {listing.thumbnailUrl ? (
        <div className="relative h-56 w-full overflow-hidden rounded-lg">
          <Image
            alt={listing.address ?? HE.detail.propertyPhoto}
            className="object-cover"
            fill
            referrerPolicy="no-referrer"
            sizes="(max-width: 640px) 100vw, 672px"
            src={listing.thumbnailUrl}
            unoptimized
          />
        </div>
      ) : null}

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {facts.map(([k, v]) => (
          <div className="flex flex-col" key={k}>
            <dt className="text-xs text-faint">{k}</dt>
            <dd className="text-sm text-foreground">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-2">
        {listing.phone ? <a
            className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover transition-colors"
            href={`tel:${listing.phone}`}
          >
            📞 {listing.phone}
          </a> : null}
        <ListingActionLinks listing={listing} size="md" />
      </div>

      <ListingMetaEditor listing={listing} />

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-muted">{HE.detail.features}</h3>
        <FeatureChips listing={listing} />
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold text-muted">{HE.detail.priceHistory}</h3>
        <PriceSparkline history={listing.priceHistory} />
        {listing.priceHistory.length > 1 ? <ul className="text-xs text-muted">
            {listing.priceHistory.map((h, i) => (
              <li className="flex justify-between" key={`${h.date}-${i}`}>
                <span>{h.date}</span>
                <span className="tabular-nums">{formatPrice(h.price)}</span>
              </li>
            ))}
          </ul> : null}
      </section>

      <p className="text-xs text-faint">
        {HE.detail.lastSeenPrefix} {listing.lastSeen ?? "—"} {HE.detail.separator} {HE.detail.idLabel} {listing.listingId}
      </p>
    </article>
  );
}
