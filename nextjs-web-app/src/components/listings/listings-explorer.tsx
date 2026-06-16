"use client";

import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, Suspense } from "react";

import { ColumnManager } from "@/components/listings/column-manager";
import { FilterBar } from "@/components/listings/filter-bar";
import { ListingDrawer } from "@/components/listings/listing-drawer";
import { VirtualTable } from "@/components/listings/virtual-table";
import { DESKTOP_COLS, useColumnPrefs, type ColPref } from "@/hooks/use-column-prefs";
import { buildListingParams } from "@/lib/listing-params";
import { HE } from "@/locales/he";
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

export const ListingsExplorer = ({
  initialPage,
  initialParams,
  initialFilters: _initialFilters,
  initialSort,
  facets,
}: {
  initialPage: ListingsPage;
  initialParams: string;
  initialFilters: ListingFilters;
  initialSort?: ListingSort;
  facets: FilterFacets;
}) => {
  // The removed/active view mode IS seeded from the URL (unlike the other
  // filters) so the removed tab is deep-linkable and survives reloads.
  const [filters, setFilters] = useState<ListingFilters>(
    _initialFilters.removed ? { removed: true } : {},
  );
  const [sort, setSort] = useState<ListingSort | undefined>(initialSort);
  const { prefs, setDesktop } = useColumnPrefs();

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

  // Eagerly fetch all pages so frontend pagination has the full dataset.
  useEffect(() => {
    if (query.hasNextPage && !query.isFetchingNextPage) {
      query.fetchNextPage();
    }
  }, [query.data, query.hasNextPage, query.isFetchingNextPage, query.fetchNextPage]);

  const items = useMemo(
    () => query.data?.pages.flatMap((p) => p.items) ?? [],
    [query.data],
  );

  const setRemovedView = (removed: boolean) =>
    setFilters((f) => (Boolean(f.removed) === removed ? f : { ...f, removed: removed || undefined }));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1 self-start rounded-lg border border-border bg-surface p-1" role="tablist">
        <ViewTab
          active={!filters.removed}
          count={facets.counts.active}
          label={HE.tabs.active}
          onClick={() => setRemovedView(false)}
        />
        <ViewTab
          active={Boolean(filters.removed)}
          count={facets.counts.removed}
          label={HE.tabs.removed}
          onClick={() => setRemovedView(true)}
        />
      </div>
      <FilterBar
        facets={facets}
        filters={filters}
        hasMore={Boolean(query.hasNextPage)}
        loading={query.isFetching && !query.isFetchingNextPage}
        onChange={setFilters}
        total={items.length}
      />
      <div className="hidden items-center justify-end sm:flex">
        <ColumnPickerButton onChange={setDesktop} prefs={prefs.desktop} />
      </div>
      <VirtualTable
        desktopPrefs={prefs.desktop}
        isError={query.isError}
        isFetching={query.isFetching && !query.isFetchingNextPage}
        isFetchingMore={query.isFetchingNextPage}
        items={items}
        mobilePrefs={prefs.mobile}
        onSortChange={setSort}
        sort={sort}
      />
      <Suspense>
        <ListingDrawer />
      </Suspense>
    </div>
  );
}

const ViewTab = ({
  active,
  count,
  label,
  onClick,
}: {
  active: boolean;
  count: number;
  label: string;
  onClick: () => void;
}) => {
  return (
    <button
      aria-selected={active}
      className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm transition-colors ${
        active
          ? "bg-surface-raised font-medium text-foreground"
          : "text-muted hover:text-foreground"
      }`}
      onClick={onClick}
      role="tab"
      type="button"
    >
      {label}
      <span
        className={`rounded-full px-1.5 py-0.5 text-xs tabular-nums ${
          active ? "bg-accent/20 text-foreground" : "bg-surface-raised text-muted"
        }`}
      >
        {count}
      </span>
    </button>
  );
}

const ColumnPickerButton = ({
  prefs,
  onChange,
}: {
  prefs: ColPref[];
  onChange: (next: ColPref[]) => void;
}) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const visibleCount = prefs.filter((p) => p.visible).length;

  return (
    <div className="relative" ref={ref}>
      <button
        aria-expanded={open}
        className={`flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-sm transition-colors ${
          open
            ? "border-accent bg-surface-raised text-foreground"
            : "bg-surface text-muted hover:text-foreground hover:bg-surface-raised"
        }`}
        onClick={() => setOpen((o) => !o)}
        type="button"
      >
        <svg
          aria-hidden="true"
          className="h-3.5 w-3.5 shrink-0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          viewBox="0 0 16 16"
        >
          <path d="M2 4h12M4 8h8M6 12h4" strokeLinecap="round" />
        </svg>
        {HE.columnManager.columns}
        <span className="tabular-nums text-xs text-faint">{visibleCount}</span>
      </button>
      {open ? (
        <div className="absolute end-0 top-full z-20 mt-1 w-52 rounded-lg border border-border bg-surface p-2 shadow-lg">
          <ColumnManager defs={DESKTOP_COLS} onChange={onChange} prefs={prefs} />
        </div>
      ) : null}
    </div>
  );
}
