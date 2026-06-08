import type { InferSelectModel } from "drizzle-orm";

import type { listings, dailySummaries } from "@/db/schema";
import type { AmenityKey } from "@/lib/features";

/** Raw row types as introspected from the (read-only) scraper schema. */
export type ListingRecord = InferSelectModel<typeof listings>;
export type DailySummaryRecord = InferSelectModel<typeof dailySummaries>;

/** One entry in `listings.price_history` (a JSONB array of snapshots). */
export interface PriceSnapshot {
  date: string;
  price: number | null;
}

/** A listing with JSONB fields parsed and amenity facets derived in JS. */
export type Listing = Omit<ListingRecord, "features" | "priceHistory"> & {
  features: string[];
  priceHistory: PriceSnapshot[];
  amenities: Record<AmenityKey, boolean>;
  hasMamad: boolean;
};

/** Slim listing reference stored in `daily_summaries.{top_listings,price_drops}`. */
export interface SummaryListing {
  listingId: string | null;
  price: number | null;
  neighborhood: string | null;
  listingUrl: string | null;
  /** Present on price-drop entries: negative price delta vs. previous snapshot. */
  delta?: number | null;
}

/** A daily summary with JSONB fields parsed. */
export type DailySummary = Omit<
  DailySummaryRecord,
  "topListings" | "priceDrops"
> & {
  topListings: SummaryListing[];
  priceDrops: SummaryListing[];
};

export type SortField = "price" | "rooms" | "sqm" | "dateFound" | "lastSeen";
export type SortDir = "asc" | "desc";

export interface ListingSort {
  field: SortField;
  dir: SortDir;
}

export interface ListingFilters {
  city?: string;
  neighborhood?: string;
  propertyType?: string;
  minPrice?: number;
  maxPrice?: number;
  minRooms?: number;
  maxRooms?: number;
  minSqm?: number;
  maxSqm?: number;
  /** Require a ממ"ד (safe room) — first-class filter. */
  mamad?: boolean;
  /** Additional required amenities (AND-combined with each other and ממ"ד). */
  amenities?: AmenityKey[];
}

export interface ListingsQuery {
  filters?: ListingFilters;
  sort?: ListingSort;
  /** Opaque keyset cursor from a previous page's `nextCursor`. */
  cursor?: string | null;
  /** Page size (clamped 1..200, default 50). */
  limit?: number;
}

export interface ListingsPage {
  items: Listing[];
  /** Pass back as `cursor` for the next page; null when exhausted. */
  nextCursor: string | null;
}

/** Distinct values + numeric bounds for building the filter UI. */
export interface FilterFacets {
  cities: string[];
  neighborhoods: string[];
  propertyTypes: string[];
  priceRange: { min: number | null; max: number | null };
  roomsRange: { min: number | null; max: number | null };
  sqmRange: { min: number | null; max: number | null };
}
