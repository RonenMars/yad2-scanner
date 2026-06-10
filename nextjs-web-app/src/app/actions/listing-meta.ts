"use server";

import { randomUUID } from "node:crypto";

import { revalidatePath } from "next/cache";

import {
  addListingComment,
  addListingNotification,
  removeListingComment,
  removeListingNotification,
  updateListingNotification,
  upsertListingMeta,
} from "@/db/queries/listing-meta";
import { DATE_SENSITIVE, toListingStatus } from "@/lib/listing-status";
import type { ListingMeta } from "@/lib/types";

export interface SaveListingMetaInput {
  listingId: string;
  status: string;
  followUpAt: string | null;
}

/**
 * Persist a listing's status + follow-up date. Comments are managed separately
 * (see `addComment` / `removeComment`).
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
  // A follow-up date is only meaningful for date-sensitive statuses; otherwise
  // clear it so switching away from "visit-scheduled" doesn't leave a stale date.
  const followUpAt =
    DATE_SENSITIVE.has(status) && input.followUpAt ? input.followUpAt : null;

  const meta = await upsertListingMeta(listingId, { status, followUpAt });
  revalidatePath("/listings");
  return meta;
}

/** Append a comment to a listing's thread; the server stamps id + createdAt. */
export async function addComment(
  listingId: string,
  body: string,
): Promise<ListingMeta> {
  const id = listingId?.trim();
  const text = body?.trim();
  if (!id) throw new Error("listingId is required");
  if (!text) throw new Error("comment is required");

  const meta = await addListingComment(id, {
    id: randomUUID(),
    body: text,
    createdAt: new Date().toISOString(),
  });
  revalidatePath("/listings");
  return meta;
}

/** Remove a comment from a listing's thread by id. */
export async function removeComment(
  listingId: string,
  commentId: string,
): Promise<ListingMeta> {
  const id = listingId?.trim();
  if (!id) throw new Error("listingId is required");
  if (!commentId) throw new Error("commentId is required");

  const meta = await removeListingComment(id, commentId);
  revalidatePath("/listings");
  return meta;
}

export interface AddNotificationInput {
  message: string;
  /** Full ISO timestamp (UTC) — converted from the datetime-local input client-side. */
  scheduledAt: string;
  /** Bake the listing URL into the message so the dispatcher sends it as-is. */
  includeLink: boolean;
  listingUrl: string | null;
}

/** Fields of a pending reminder the user may still edit. */
export interface NotificationPatch {
  message?: string;
  scheduledAt?: string;
}

function assertScheduledAt(value: string): void {
  if (!value || Number.isNaN(new Date(value).getTime())) {
    throw new Error("scheduledAt must be a valid timestamp");
  }
}

/** Schedule a reminder; the server stamps the id, `remind.py` dispatches it. */
export async function addNotification(
  listingId: string,
  input: AddNotificationInput,
): Promise<ListingMeta> {
  const id = listingId?.trim();
  const message = input.message?.trim();
  if (!id) throw new Error("listingId is required");
  if (!message) throw new Error("message is required");
  assertScheduledAt(input.scheduledAt);

  const finalMessage =
    input.includeLink && input.listingUrl
      ? `${message}\n${input.listingUrl}`
      : message;

  const meta = await addListingNotification(id, {
    id: randomUUID(),
    message: finalMessage,
    scheduledAt: input.scheduledAt,
  });
  revalidatePath("/listings");
  return meta;
}

/** Edit a reminder's message / schedule by id. */
export async function updateNotification(
  listingId: string,
  notificationId: string,
  patch: NotificationPatch,
): Promise<ListingMeta> {
  const id = listingId?.trim();
  if (!id) throw new Error("listingId is required");
  if (!notificationId) throw new Error("notificationId is required");

  const clean: NotificationPatch = {};
  if (patch.message !== undefined) {
    const message = patch.message.trim();
    if (!message) throw new Error("message is required");
    clean.message = message;
  }
  if (patch.scheduledAt !== undefined) {
    assertScheduledAt(patch.scheduledAt);
    clean.scheduledAt = patch.scheduledAt;
  }

  const meta = await updateListingNotification(id, notificationId, clean);
  revalidatePath("/listings");
  return meta;
}

/** Remove a reminder from a listing by id. */
export async function removeNotification(
  listingId: string,
  notificationId: string,
): Promise<ListingMeta> {
  const id = listingId?.trim();
  if (!id) throw new Error("listingId is required");
  if (!notificationId) throw new Error("notificationId is required");

  const meta = await removeListingNotification(id, notificationId);
  revalidatePath("/listings");
  return meta;
}
