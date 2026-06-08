"use server";

import { revalidatePath } from "next/cache";

import { upsertListingMeta } from "@/db/queries/listing-meta";
import { DATE_SENSITIVE, toListingStatus } from "@/lib/listing-status";
import type { ListingMeta } from "@/lib/types";

export interface SaveListingMetaInput {
  listingId: string;
  status: string;
  comment: string | null;
  followUpAt: string | null;
}

/**
 * Persist a listing's tracking meta (status / comment / follow-up date).
 *
 * Reachable via direct POST, so we sanitize every field here. Access itself is
 * gated site-wide by the Basic-auth `proxy` (see `src/proxy.ts`), which runs on
 * all non-static routes including Server Action requests.
 */
export async function saveListingMeta(
  input: SaveListingMetaInput,
): Promise<ListingMeta> {
  const listingId = input.listingId?.trim();
  if (!listingId) throw new Error("listingId is required");

  const status = toListingStatus(input.status);
  const comment = input.comment?.trim() ? input.comment.trim() : null;
  // A follow-up date is only meaningful for date-sensitive statuses; otherwise
  // clear it so switching away from "visit-scheduled" doesn't leave a stale date.
  const followUpAt =
    DATE_SENSITIVE.has(status) && input.followUpAt ? input.followUpAt : null;

  const meta = await upsertListingMeta(listingId, { status, comment, followUpAt });
  revalidatePath("/listings");
  return meta;
}
