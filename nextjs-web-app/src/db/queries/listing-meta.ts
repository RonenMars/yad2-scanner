import { sql } from "drizzle-orm";

import { db } from "@/db/client";
import { listingUserMeta } from "@/db/schema.app";
import { toListingStatus, type ListingStatus } from "@/lib/listing-status";
import type { ListingMeta } from "@/lib/types";

/** The user-editable fields written by the listing-meta editor. */
export interface ListingMetaPatch {
  status: ListingStatus;
  comment: string | null;
  followUpAt: string | null;
}

/**
 * Insert-or-update the web-owned tracking meta for a listing (keyed by the
 * stable Yad2 `listing_id`). Returns the hydrated `ListingMeta` for the caller
 * to fold back into its `Listing`. neon-http supports writes + RETURNING.
 */
export async function upsertListingMeta(
  listingId: string,
  patch: ListingMetaPatch,
): Promise<ListingMeta> {
  const fields = {
    status: patch.status,
    comment: patch.comment,
    followUpAt: patch.followUpAt,
    updatedAt: sql`now()`,
  };

  const [row] = await db
    .insert(listingUserMeta)
    .values({ listingId, ...fields })
    .onConflictDoUpdate({ target: listingUserMeta.listingId, set: fields })
    .returning();

  return {
    status: toListingStatus(row.status),
    comment: row.comment ?? null,
    followUpAt: row.followUpAt ?? null,
    metaUpdatedAt: row.updatedAt ?? null,
  };
}
