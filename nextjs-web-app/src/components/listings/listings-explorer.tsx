"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState, Suspense } from "react";

import { FilterBar } from "@/components/listings/filter-bar";
import { ListingDrawer } from "@/components/listings/listing-drawer";
import { VirtualTable } from "@/components/listings/virtual-table";
import { buildListingParams } from "@/lib/listing-params";
import type {
  FilterFacets,
  ListingFilters,
  ListingSort,
  ListingsPage,
} from "@/lib/types";

async function fetchPage(
  params: string,
  cursor: string | null,
): Promise<ListingsPage> {
  const sp = new URLSearchParams(params);
  if (cursor) sp.set("cursor", cursor);
  const res = await fetch(`/api/listings?${sp.toString()}`);
  if (!res.ok) throw new Error(`Failed to load listings (${res.status})`);
  return res.json();
}

export function ListingsExplorer({
  initialPage,
  initialParams,
  initialFilters,
  initialSort,
  facets,
}: {
  initialPage: ListingsPage;
  initialParams: string;
  initialFilters: ListingFilters;
  initialSort?: ListingSort;
  facets: FilterFacets;
}) {
  const [filters, setFilters] = useState<ListingFilters>(initialFilters);
  const [sort, setSort] = useState<ListingSort | undefined>(initialSort);

  const params = useMemo(
    () => buildListingParams(filters, sort).toString(),
    [filters, sort],
  );

  // Reflect filter/sort in the URL for shareability without a server round-trip
  // (so no RSC refetch / layout shift); the drawer's deep-link uses real routes.
  useEffect(() => {
    const qs = params ? `?${params}` : "";
    window.history.replaceState(null, "", `/listings${qs}`);
  }, [params]);

  const query = useInfiniteQuery({
    queryKey: ["listings", params],
    queryFn: ({ pageParam }) => fetchPage(params, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // Seed the first page from the server render when params are unchanged.
    initialData:
      params === initialParams
        ? { pages: [initialPage], pageParams: [null] }
        : undefined,
    // Keep showing previous data while new sort/filter results load — no blank flash.
    placeholderData: (prev) => prev,
  });

  const items = useMemo(
    () => query.data?.pages.flatMap((p) => p.items) ?? [],
    [query.data],
  );

  return (
    <div className="flex flex-col gap-4">
      <FilterBar
        filters={filters}
        facets={facets}
        onChange={setFilters}
        total={items.length}
        hasMore={Boolean(query.hasNextPage)}
        loading={query.isFetching}
      />
      <VirtualTable
        items={items}
        sort={sort}
        onSortChange={setSort}
        hasNextPage={Boolean(query.hasNextPage)}
        isFetching={query.isFetching}
        isFetchingNextPage={query.isFetchingNextPage}
        fetchNextPage={query.fetchNextPage}
        isError={query.isError}
      />
      <Suspense>
        <ListingDrawer />
      </Suspense>
    </div>
  );
}
