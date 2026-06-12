"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState, useTransition } from "react";

import {
  addComment,
  addNotification,
  removeComment,
  removeNotification,
  saveListingMeta,
  updateNotification,
  type AddNotificationInput,
  type NotificationPatch,
  type SaveListingMetaInput,
} from "@/app/actions/listing-meta";
import { HE } from "@/locales/he";
import type { ListingMeta, ListingsPage } from "@/lib/types";

type InfiniteListings = {
  pages: ListingsPage[];
  pageParams: unknown[];
};

/**
 * Fold freshly-saved meta into every cached `["listings", …]` infinite query so
 * the table reflects an edit immediately — whether it came from the inline cell
 * or the drawer — without refetching pages or losing scroll position.
 */
function patchCache(
  data: InfiniteListings | undefined,
  listingId: string,
  meta: ListingMeta,
): InfiniteListings | undefined {
  if (!data) return data;
  return {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.map((it) =>
        it.listingId === listingId ? { ...it, ...meta } : it,
      ),
    })),
  };
}

/**
 * Shared save handlers for the listing-meta editors: status/follow-up via
 * `save`, and the comment thread via `addComment` / `removeComment`. Each runs
 * its Server Action inside a transition, patches the React Query cache with the
 * returned meta, and surfaces a pending/error state. Resolves to the saved meta
 * (or null on failure).
 */
export function useMetaSaver() {
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const run = (
    listingId: string,
    action: () => Promise<ListingMeta>,
  ): Promise<ListingMeta | null> =>
    new Promise((resolve) => {
      setError(null);
      startTransition(async () => {
        try {
          const meta = await action();
          queryClient.setQueriesData<InfiniteListings>(
            { queryKey: ["listings"] },
            (data) => patchCache(data, listingId, meta),
          );
          resolve(meta);
        } catch {
          setError(HE.meta.saveFailed);
          resolve(null);
        }
      });
    });

  return {
    pending,
    error,
    save: (input: SaveListingMetaInput) =>
      run(input.listingId, () => saveListingMeta(input)),
    addComment: (listingId: string, body: string) =>
      run(listingId, () => addComment(listingId, body)),
    removeComment: (listingId: string, commentId: string) =>
      run(listingId, () => removeComment(listingId, commentId)),
    addNotification: (listingId: string, input: AddNotificationInput) =>
      run(listingId, () => addNotification(listingId, input)),
    updateNotification: (
      listingId: string,
      notificationId: string,
      patch: NotificationPatch,
    ) => run(listingId, () => updateNotification(listingId, notificationId, patch)),
    removeNotification: (listingId: string, notificationId: string) =>
      run(listingId, () => removeNotification(listingId, notificationId)),
  };
}
