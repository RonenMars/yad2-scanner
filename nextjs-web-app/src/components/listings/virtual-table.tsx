"use client";

import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
  type VisibilityState,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { MetaPopover } from "@/components/listings/meta-popover";
import { StatusCell } from "@/components/listings/status-cell";
import { formatNumber, formatPrice, formatRooms, formatSqm } from "@/lib/format";
import { HE } from "@/locales/he";
import type { Listing, ListingSort, SortField } from "@/lib/types";

// ─── TanStack Table column meta augmentation ─────────────────────────────────
declare module "@tanstack/react-table" {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    align?: "start" | "end" | "center";
  }
}

const ROW_HEIGHT = 52;
const col = createColumnHelper<Listing>();

// Columns defined right-to-left (first = rightmost under dir="rtl").
// enableSorting: true only for columns that match a server SortField.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const COLUMNS: ColumnDef<Listing, any>[] = [
  col.accessor("propertyType", {
    id: "propertyType",
    header: HE.columns.type,
    size: 80,
    enableSorting: false,
    cell: (info) => info.getValue() ?? "—",
  }),
  col.accessor("rooms", {
    id: "rooms",
    header: HE.columns.rooms,
    size: 70,
    enableSorting: true,
    meta: { align: "center" },
    cell: (info) => formatRooms(info.getValue() as number | null),
  }),
  col.accessor("neighborhood", {
    id: "neighborhood",
    header: HE.columns.neighborhood,
    size: 120,
    enableSorting: false,
    cell: (info) => info.getValue() ?? "—",
  }),
  col.accessor("address", {
    id: "address",
    header: HE.columns.address,
    size: 160,
    enableSorting: false,
    cell: (info) => info.getValue() ?? "—",
  }),
  col.accessor("floor", {
    id: "floor",
    header: HE.columns.floor,
    size: 70,
    enableSorting: false,
    meta: { align: "center" },
    cell: (info) => info.getValue() ?? "—",
  }),
  col.accessor("sqm", {
    id: "sqm",
    header: HE.columns.sqm,
    size: 70,
    enableSorting: true,
    meta: { align: "center" },
    cell: (info) => formatNumber(info.getValue() as number | null),
  }),
  col.accessor("hasMamad", {
    id: "mamad",
    header: HE.columns.mamad,
    size: 60,
    enableSorting: false,
    meta: { align: "center" },
    cell: (info) => (info.getValue() ? "✅" : "❌"),
  }),
  col.accessor("price", {
    id: "price",
    header: HE.columns.price,
    size: 100,
    enableSorting: true,
    meta: { align: "end" },
    cell: (info) => (
      <span className="font-semibold tabular-nums">
        {formatPrice(info.getValue() as number | null)}
      </span>
    ),
  }),
  col.display({
    id: "status",
    header: HE.columns.status,
    size: 160,
    enableSorting: false,
    cell: (info) => <StatusCell listing={info.row.original} />,
  }),
  col.display({
    id: "comment",
    header: HE.columns.notes,
    size: 150,
    enableSorting: false,
    cell: (info) => {
      const l = info.row.original;
      const hasComments = l.comments.length > 0;
      const preview = l.comments.at(-1)?.body;
      return (
        <MetaPopover
          listing={l}
          ariaLabel={HE.meta.editNote}
          autoFocusInput={!hasComments}
          className={
            hasComments
              ? "w-full cursor-pointer truncate text-start hover:text-zinc-900"
              : "flex w-full cursor-pointer items-center gap-1 text-start text-zinc-400 hover:text-zinc-600"
          }
        >
          {hasComments ? <>💬 {preview}</> : <>+ {HE.meta.addComment}</>}
        </MetaPopover>
      );
    },
  }),
  col.accessor("city", {
    id: "city",
    header: HE.columns.city,
    size: 90,
    enableSorting: false,
    cell: (info) => info.getValue() ?? "—",
  }),
];

// ─── Mobile detection ────────────────────────────────────────────────────────
function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const update = () => setIsMobile(window.innerWidth < 768);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  return isMobile;
}

// ─── Responsive column visibility ────────────────────────────────────────────
// Desktop ≥1280px : all columns  (~1130 px total)
// Tablet  768–1279: hide address, floor, sqm, comment, city  (~590 px)
// Mobile  <768px  : show only type, price, status  (~340 px)
function useColumnVisibility(): VisibilityState {
  const [vis, setVis] = useState<VisibilityState>({});

  useEffect(() => {
    function update() {
      const w = window.innerWidth;
      if (w < 768) {
        setVis({
          rooms: false,
          neighborhood: false,
          address: false,
          floor: false,
          sqm: false,
          mamad: false,
          comment: false,
          city: false,
        });
      } else if (w < 1280) {
        setVis({ address: false, floor: false, sqm: false, comment: false, city: false });
      } else {
        setVis({});
      }
    }
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  return vis;
}

// ─── Sort state converters ────────────────────────────────────────────────────
function toSortingState(sort: ListingSort | undefined): SortingState {
  return sort ? [{ id: sort.field, desc: sort.dir === "desc" }] : [];
}

function fromSortingState(s: SortingState): ListingSort | undefined {
  const [first] = s;
  if (!first) return undefined;
  return { field: first.id as SortField, dir: first.desc ? "desc" : "asc" };
}

// ─── Expanded row detail panel ────────────────────────────────────────────────
function ExpandedRow({ listing, fullHref }: { listing: Listing; fullHref?: string }) {
  const facts = [
    listing.address,
    listing.floor ? `${HE.columns.floor} ${listing.floor}` : null,
    listing.sqm ? formatSqm(listing.sqm) : null,
    listing.hasMamad ? HE.columns.mamad : null,
  ].filter(Boolean) as string[];

  const latestComment = listing.comments.at(-1)?.body;
  const hasComments = listing.comments.length > 0;
  const followUp = listing.followUpAt;

  return (
    <div
      className="border-t border-zinc-100 bg-zinc-50/70 px-3 py-2.5"
      // Prevent the row-level click from toggling collapse when interacting here
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {/* Facts row */}
      <div className="flex items-center gap-x-3 text-xs text-zinc-700">
        {facts.map((f) => (
          <span key={f} className="shrink-0">{f}</span>
        ))}
        <MetaPopover
          listing={listing}
          ariaLabel={HE.meta.editNote}
          autoFocusInput={!hasComments}
          className={
            hasComments
              ? "flex-1 truncate text-end italic hover:text-zinc-900"
              : "flex flex-1 cursor-pointer items-center justify-end gap-1 text-zinc-400 hover:text-zinc-600"
          }
        >
          {hasComments ? <>💬 {latestComment}</> : <>+ {HE.meta.addComment}</>}
        </MetaPopover>
        {followUp && (
          <span className="shrink-0">📅 {followUp}</span>
        )}
      </div>

      {/* Action row */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {listing.phone && (
          <a
            href={`tel:${listing.phone}`}
            className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-100"
          >
            📞 {listing.phone}
          </a>
        )}
        {listing.listingUrl && (
          <a
            href={listing.listingUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-100"
          >
            {HE.detail.viewOnYad2}
          </a>
        )}
        {listing.mapUrl && (
          <a
            href={listing.mapUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs text-zinc-700 hover:bg-zinc-100"
          >
            {HE.detail.viewMap}
          </a>
        )}
        {fullHref && (
          <Link
            href={fullHref}
            scroll={false}
            className="rounded bg-zinc-900 px-2 py-1 text-xs font-medium text-white hover:bg-zinc-700"
          >
            {HE.detail.viewFull}
          </Link>
        )}
      </div>
    </div>
  );
}

// ─── Component ───────────────────────────────────────────────────────────────
export function VirtualTable({
  items,
  sort,
  onSortChange,
  hasNextPage,
  isFetching,
  isFetchingNextPage,
  fetchNextPage,
  isError,
}: {
  items: Listing[];
  sort?: ListingSort;
  onSortChange: (s: ListingSort) => void;
  hasNextPage: boolean;
  isFetching: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  isError: boolean;
}) {
  const parentRef = useRef<HTMLDivElement>(null);
  const columnVisibility = useColumnVisibility();
  const isMobile = useIsMobile();
  const sortingState = toSortingState(sort);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const table = useReactTable({
    data: items,
    columns: COLUMNS,
    getCoreRowModel: getCoreRowModel(),
    manualSorting: true,
    enableSortingRemoval: false,
    state: { sorting: sortingState, columnVisibility },
    onSortingChange: (updater) => {
      const next =
        typeof updater === "function" ? updater(sortingState) : updater;
      const ls = fromSortingState(next);
      if (ls) onSortChange(ls);
    },
  });

  const rows = table.getRowModel().rows;

  // measureElement lets the virtualizer handle rows that expand beyond ROW_HEIGHT.
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    measureElement: (el) => el.getBoundingClientRect().height,
    overscan: 10,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const lastVirtualItem = virtualItems.at(-1);

  useEffect(() => {
    if (!lastVirtualItem) return;
    if (
      lastVirtualItem.index >= rows.length - 8 &&
      hasNextPage &&
      !isFetchingNextPage
    ) {
      fetchNextPage();
    }
  }, [lastVirtualItem, rows.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const visibleColumns = table.getVisibleLeafColumns();
  const gridTemplateColumns = visibleColumns.map((c) => `${c.getSize()}px`).join(" ");
  const minWidth = visibleColumns.reduce((s, c) => s + c.getSize(), 0);

  return (
    <div className="relative overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm">
      {/* Subtle sliding bar while re-fetching (sort/filter change); old data stays visible */}
      {isFetching && !isFetchingNextPage && (
        <div className="absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden bg-zinc-200">
          <div className="h-full w-1/2 animate-pulse bg-zinc-500" />
        </div>
      )}

      <div className="overflow-x-auto">
        <div style={{ minWidth }}>
          {/* Header */}
          {table.getHeaderGroups().map((hg) => (
            <div
              key={hg.id}
              className="grid border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-600"
              style={{ gridTemplateColumns }}
            >
              {hg.headers.map((header) => {
                const canSort = header.column.getCanSort();
                const sorted = header.column.getIsSorted();
                const align = header.column.columnDef.meta?.align;
                return (
                  <button
                    key={header.id}
                    type="button"
                    disabled={!canSort}
                    onClick={header.column.getToggleSortingHandler()}
                    className={`flex items-center gap-1 px-3 py-2 ${alignClass(align)} ${
                      canSort
                        ? "cursor-pointer hover:text-zinc-900"
                        : "cursor-default"
                    } ${sorted ? "text-zinc-900" : ""}`}
                  >
                    {flexRender(header.column.columnDef.header, header.getContext())}
                    {sorted && <span>{sorted === "asc" ? "▲" : "▼"}</span>}
                  </button>
                );
              })}
            </div>
          ))}

          {/* Body */}
          <div ref={parentRef} className="h-[68vh] overflow-y-auto">
            {rows.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-sm text-zinc-500">
                {isError ? HE.table.loadError : HE.table.noResults}
              </div>
            ) : (
              <div
                style={{ height: virtualizer.getTotalSize(), position: "relative" }}
              >
                {virtualItems.map((vi) => {
                  const row = rows[vi.index];
                  const l = row.original;
                  const listingId = l.listingId ?? String(l.id);
                  const isExpanded = expandedId === listingId;
                  const href = l.listingId
                    ? `/listings/${encodeURIComponent(l.listingId)}`
                    : undefined;

                  const toggle = () =>
                    setExpandedId((prev) => (prev === listingId ? null : listingId));

                  const style = {
                    position: "absolute" as const,
                    top: 0,
                    insetInlineStart: 0,
                    width: "100%",
                    transform: `translateY(${vi.start}px)`,
                  };

                  const cells = (
                    <div
                      className="grid items-center text-sm text-zinc-700"
                      style={{ gridTemplateColumns, height: ROW_HEIGHT }}
                    >
                      {row.getVisibleCells().map((cell) => (
                        <div
                          key={cell.id}
                          className={`truncate px-3 ${alignClass(
                            cell.column.columnDef.meta?.align,
                          )}`}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </div>
                      ))}
                    </div>
                  );

                  // Desktop: navigate to listing page on click (no accordion).
                  // Mobile: expand/collapse accordion inline.
                  return isMobile ? (
                    <div
                      key={l.id}
                      data-index={vi.index}
                      ref={virtualizer.measureElement}
                      role="button"
                      tabIndex={0}
                      onClick={toggle}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          toggle();
                        }
                      }}
                      style={style}
                      className={`cursor-pointer border-b border-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-400 ${
                        isExpanded ? "bg-zinc-50" : "hover:bg-zinc-50"
                      }`}
                    >
                      {cells}
                      {isExpanded && <ExpandedRow listing={l} fullHref={href} />}
                    </div>
                  ) : (
                    <Link
                      key={l.id}
                      href={href ?? "#"}
                      scroll={false}
                      data-index={vi.index}
                      ref={virtualizer.measureElement}
                      style={style}
                      className="block border-b border-zinc-100 hover:bg-zinc-50"
                    >
                      {cells}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {isFetchingNextPage && (
        <div className="border-t border-zinc-100 py-2 text-center text-xs text-zinc-500">
          {HE.table.loadingMore}
        </div>
      )}
    </div>
  );
}

function alignClass(align?: "start" | "end" | "center"): string {
  if (align === "end") return "justify-end text-end";
  if (align === "center") return "justify-center text-center";
  return "justify-start text-start";
}
