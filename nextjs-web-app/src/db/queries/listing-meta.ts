import { eq, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { listingUserMeta } from "@/db/schema.app";
import { toListingStatus, type ListingStatus } from "@/lib/listing-status";
import type { ListingComment, ListingMeta } from "@/lib/types";

/** Status / follow-up fields written by the status editor (comments are separate). */
export interface ListingMetaPatch {
  status: ListingStatus;
  followUpAt: string | null;
}

function toMeta(row: typeof listingUserMeta.$inferSelect): ListingMeta {
  return {
    status: toListingStatus(row.status),
    comments: (row.comments as ListingComment[] | null) ?? [],
    followUpAt: row.followUpAt ?? null,
    metaUpdatedAt: row.updatedAt ?? null,
  };
}

/**
 * Insert-or-update a listing's status / follow-up date (keyed by the stable Yad2
 * `listing_id`). Leaves the `comments` thread untouched — on insert it defaults
 * to `[]`, and on conflict it isn't in the update set. Returns the hydrated meta.
 */
export async function upsertListingMeta(
  listingId: string,
  patch: ListingMetaPatch,
): Promise<ListingMeta> {
  const fields = {
    status: patch.status,
    followUpAt: patch.followUpAt,
    updatedAt: sql`now()`,
  };

  const [row] = await db
    .insert(listingUserMeta)
    .values({ listingId, ...fields })
    .onConflictDoUpdate({ target: listingUserMeta.listingId, set: fields })
    .returning();

  return toMeta(row);
}

/** Read the current comment thread for a listing (empty if no meta row yet). */
async function currentComments(listingId: string): Promise<ListingComment[]> {
  const [row] = await db
    .select({ comments: listingUserMeta.comments })
    .from(listingUserMeta)
    .where(eq(listingUserMeta.listingId, listingId))
    .limit(1);
  return (row?.comments as ListingComment[] | null) ?? [];
}

/** Persist a new comment thread, creating the meta row if needed. */
async function writeComments(
  listingId: string,
  comments: ListingComment[],
): Promise<ListingMeta> {
  const [row] = await db
    .insert(listingUserMeta)
    .values({ listingId, comments })
    .onConflictDoUpdate({
      target: listingUserMeta.listingId,
      set: { comments, updatedAt: sql`now()` },
    })
    .returning();
  return toMeta(row);
}

/** Append a comment (server-stamped id + createdAt) to a listing's thread. */
export async function addListingComment(
  listingId: string,
  comment: ListingComment,
): Promise<ListingMeta> {
  const next = [...(await currentComments(listingId)), comment];
  return writeComments(listingId, next);
}

/** Remove a comment by id from a listing's thread. */
export async function removeListingComment(
  listingId: string,
  commentId: string,
): Promise<ListingMeta> {
  const next = (await currentComments(listingId)).filter(
    (c) => c.id !== commentId,
  );
  return writeComments(listingId, next);
}
