import type { InferSelectModel } from "drizzle-orm";

import type { listings, dailySummaries } from "@/db/schema";
import type { listingUserMeta } from "@/db/schema.app";
import type { AmenityKey } from "@/lib/features";
import type { ListingStatus } from "@/lib/listing-status";

/** Raw row types as introspected from the (read-only) scraper schema. */
export type ListingRecord = InferSelectModel<typeof listings>;
export type DailySummaryRecord = InferSelectModel<typeof dailySummaries>;

/** Web-owned per-listing tracking metadata (see `db/schema.app.ts`). */
export type ListingUserMetaRecord = InferSelectModel<typeof listingUserMeta>;

/** One timestamped comment in a listing's thread. */
export interface ListingComment {
  id: string;
  body: string;
  /** ISO timestamp set server-side when the comment is added. */
  createdAt: string;
}

/** One scheduled reminder for a listing, dispatched by `remind.py`. */
export interface Notification {
  id: string;
  /** Final text to send (listing link baked in when "include link" was on). */
  message: string;
  /** ISO timestamp (UTC) of when to dispatch. */
  scheduledAt: string;
  /** ISO timestamp stamped by the dispatcher; undefined = still pending. */
  sentAt?: string;
}

/** Just the user-editable tracking fields, hydrated onto every `Listing`. */
export interface ListingMeta {
  status: ListingStatus;
  /** Append-only thread of comments, oldest → newest. */
  comments: ListingComment[];
  /** Scheduled reminders, oldest → newest. */
  notifications: Notification[];
  /** ISO-ish datetime string (date+time) for time-sensitive statuses. */
  followUpAt: string | null;
  /** When the meta was last saved; null if never edited. */
  metaUpdatedAt: string | null;
}

/** One entry in `listings.price_history` (a JSONB array of snapshots). */
export interface PriceSnapshot {
  date: string;
  price: number | null;
}

/** A listing with JSONB fields parsed, amenity facets derived, and user meta. */
export type Listing = Omit<ListingRecord, "features" | "priceHistory"> &
  ListingMeta & {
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
  /** Restrict to listings with any of these tracking statuses. */
  status?: ListingStatus[];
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
