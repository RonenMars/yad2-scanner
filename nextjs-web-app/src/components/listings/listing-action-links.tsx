import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

/**
 * External action buttons for a listing (open on Yad2 / open map).
 * size="sm" for the accordion row; size="md" for the drawer.
 */
export const ListingActionLinks = ({
  listing,
  size = "sm",
}: {
  listing: Listing;
  size?: "sm" | "md";
}) => {
  const cls =
    size === "sm"
      ? "rounded border border-muted px-2 py-1 text-xs font-medium text-foreground hover:bg-surface-raised transition-colors"
      : "rounded-md border border-muted px-3 py-2 text-sm font-medium text-foreground hover:bg-surface-raised transition-colors";

  return (
    <>
      {listing.listingUrl && (
        <a
          href={listing.listingUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cls}
        >
          🔗 {HE.detail.viewOnYad2}
        </a>
      )}
      {listing.mapUrl && (
        <a
          href={listing.mapUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cls}
        >
          🗺️ {HE.detail.viewMap}
        </a>
      )}
    </>
  );
}
