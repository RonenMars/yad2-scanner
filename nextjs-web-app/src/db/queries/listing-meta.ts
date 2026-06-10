import { eq, sql } from "drizzle-orm";

import { db } from "@/db/client";
import { listingUserMeta } from "@/db/schema.app";
import { toListingStatus, type ListingStatus } from "@/lib/listing-status";
import type { ListingComment, ListingMeta, Notification } from "@/lib/types";

/** Status / follow-up fields written by the status editor (comments are separate). */
export interface ListingMetaPatch {
  status: ListingStatus;
  followUpAt: string | null;
}

function toMeta(row: typeof listingUserMeta.$inferSelect): ListingMeta {
  return {
    status: toListingStatus(row.status),
    comments: (row.comments as ListingComment[] | null) ?? [],
    notifications: (row.notifications as Notification[] | null) ?? [],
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

/** Read the current notifications for a listing (empty if no meta row yet). */
async function currentNotifications(listingId: string): Promise<Notification[]> {
  const [row] = await db
    .select({ notifications: listingUserMeta.notifications })
    .from(listingUserMeta)
    .where(eq(listingUserMeta.listingId, listingId))
    .limit(1);
  return (row?.notifications as Notification[] | null) ?? [];
}

/** Persist a new notifications array, creating the meta row if needed. */
async function writeNotifications(
  listingId: string,
  notifications: Notification[],
): Promise<ListingMeta> {
  const [row] = await db
    .insert(listingUserMeta)
    .values({ listingId, notifications })
    .onConflictDoUpdate({
      target: listingUserMeta.listingId,
      set: { notifications, updatedAt: sql`now()` },
    })
    .returning();
  return toMeta(row);
}

/** Append a notification (server-stamped id) to a listing's reminders. */
export async function addListingNotification(
  listingId: string,
  notification: Notification,
): Promise<ListingMeta> {
  const next = [...(await currentNotifications(listingId)), notification];
  return writeNotifications(listingId, next);
}

/** Patch a notification's message / schedule by id. */
export async function updateListingNotification(
  listingId: string,
  notificationId: string,
  patch: Partial<Pick<Notification, "message" | "scheduledAt">>,
): Promise<ListingMeta> {
  const next = (await currentNotifications(listingId)).map((n) =>
    n.id === notificationId ? { ...n, ...patch } : n,
  );
  return writeNotifications(listingId, next);
}

/** Remove a notification by id from a listing's reminders. */
export async function removeListingNotification(
  listingId: string,
  notificationId: string,
): Promise<ListingMeta> {
  const next = (await currentNotifications(listingId)).filter(
    (n) => n.id !== notificationId,
  );
  return writeNotifications(listingId, next);
}
