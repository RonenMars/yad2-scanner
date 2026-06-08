"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useState, useTransition } from "react";

import {
  saveListingMeta,
  type SaveListingMetaInput,
} from "@/app/actions/listing-meta";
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
 * Shared save handler for the listing-meta editors. Calls the Server Action
 * inside a transition, patches the React Query cache on success, and surfaces a
 * pending/error state. Resolves to the saved meta (or null on failure).
 */
export function useMetaSaver() {
  const queryClient = useQueryClient();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const save = (input: SaveListingMetaInput): Promise<ListingMeta | null> =>
    new Promise((resolve) => {
      setError(null);
      startTransition(async () => {
        try {
          const meta = await saveListingMeta(input);
          queryClient.setQueriesData<InfiniteListings>(
            { queryKey: ["listings"] },
            (data) => patchCache(data, input.listingId, meta),
          );
          resolve(meta);
        } catch {
          setError("שמירה נכשלה");
          resolve(null);
        }
      });
    });

  return { save, pending, error };
}
