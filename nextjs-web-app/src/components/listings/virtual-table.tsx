"use client";

import { useVirtualizer } from "@tanstack/react-virtual";
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";

import { MetaPopover } from "@/components/listings/meta-popover";
import { StatusCell } from "@/components/listings/status-cell";
import {
  formatNumber,
  formatPrice,
  formatRooms,
} from "@/lib/format";
import { formatCommentDate } from "@/lib/format-comment-date";
import type { Listing, ListingSort, SortField } from "@/lib/types";

const ROW_HEIGHT = 52;

interface Column {
  key: string;
  label: string;
  width: number;
  field?: SortField;
  align?: "start" | "end" | "center";
  /** Override the body-cell wrapper classes (default: `truncate px-3 …align`). */
  cell?: string;
  render: (l: Listing) => ReactNode;
}

// Order is right-to-left (first entry = rightmost column under dir="rtl").
const COLUMNS: Column[] = [
  {
    key: "propertyType",
    label: "סוג",
    width: 130,
    render: (l) => l.propertyType ?? "—",
  },
  {
    key: "rooms",
    label: "חדרים",
    width: 80,
    field: "rooms",
    align: "center",
    render: (l) => formatRooms(l.rooms),
  },
  {
    key: "neighborhood",
    label: "שכונה",
    width: 150,
    render: (l) => l.neighborhood ?? "—",
  },
  {
    key: "address",
    label: "כתובת",
    width: 200,
    render: (l) => l.address ?? "—",
  },
  {
    key: "floor",
    label: "קומה",
    width: 80,
    align: "center",
    render: (l) => l.floor ?? "—",
  },
  {
    key: "sqm",
    label: "מ״ר",
    width: 80,
    field: "sqm",
    align: "center",
    render: (l) => formatNumber(l.sqm),
  },
  {
    key: "mamad",
    label: 'ממ"ד',
    width: 70,
    align: "center",
    render: (l) => (l.hasMamad ? "✅" : "❌"),
  },
  {
    key: "price",
    label: "מחיר",
    width: 110,
    field: "price",
    align: "end",
    render: (l) => (
      <span className="font-semibold tabular-nums">{formatPrice(l.price)}</span>
    ),
  },
  {
    key: "status",
    label: "סטטוס",
    width: 180,
    render: (l) => <StatusCell listing={l} />,
  },
  {
    key: "comment",
    label: "הערות",
    width: 200,
    // No wrapper padding/centering: the trigger below stretches edge-to-edge so
    // a click anywhere in the cell opens the popover.
    cell: "flex self-stretch overflow-hidden",
    render: (l) => {
      const last = l.comments.at(-1);
      return (
        <MetaPopover
          listing={l}
          ariaLabel="הערות"
          // Fills the whole cell so a click anywhere (not just on the text/icon)
          // opens the popover.
          className="flex h-full w-full cursor-pointer flex-col justify-center gap-0.5 overflow-hidden px-3 text-start hover:bg-zinc-50"
        >
          {last ? (
            <>
              <span className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate">{last.body}</span>
                {l.comments.length > 1 && (
                  <span className="shrink-0 text-xs text-zinc-400">
                    ({l.comments.length})
                  </span>
                )}
              </span>
              <span className="truncate text-[10px] text-zinc-400">
                {formatCommentDate(last.createdAt)}
              </span>
            </>
          ) : (
            <span className="text-base text-zinc-300" aria-label="הוסף הערה">
              💬
            </span>
          )}
        </MetaPopover>
      );
    },
  },
  { key: "city", label: "עיר", width: 110, render: (l) => l.city ?? "—" },
];

const GRID = COLUMNS.map((c) => `${c.width}px`).join(" ");
const MIN_WIDTH = COLUMNS.reduce((s, c) => s + c.width, 0);

function nextSort(current: ListingSort | undefined, field: SortField): ListingSort {
  if (current?.field === field) {
    return { field, dir: current.dir === "asc" ? "desc" : "asc" };
  }
  const dir = field === "dateFound" || field === "lastSeen" ? "desc" : "asc";
  return { field, dir };
}

export function VirtualTable({
  items,
  sort,
  onSortChange,
  hasNextPage,
  isFetchingNextPage,
  fetchNextPage,
  isError,
}: {
  items: Listing[];
  sort?: ListingSort;
  onSortChange: (s: ListingSort) => void;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => void;
  isError: boolean;
}) {
  const parentRef = useRef<HTMLDivElement>(null);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 10,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const last = virtualItems.at(-1);

  // Infinite scroll: prefetch the next page as the tail comes into view.
  useEffect(() => {
    if (!last) return;
    if (last.index >= items.length - 8 && hasNextPage && !isFetchingNextPage) {
      fetchNextPage();
    }
  }, [last, items.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  return (
    <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white shadow-sm">
      <div className="overflow-x-auto">
        <div style={{ minWidth: MIN_WIDTH }}>
          {/* Header */}
          <div
            className="grid border-b border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-600"
            style={{ gridTemplateColumns: GRID }}
          >
            {COLUMNS.map((c) => {
              const sortable = Boolean(c.field);
              const activeSort = sort?.field === c.field;
              return (
                <button
                  key={c.key}
                  type="button"
                  disabled={!sortable}
                  onClick={() =>
                    c.field && onSortChange(nextSort(sort, c.field))
                  }
                  className={`flex items-center gap-1 px-3 py-2 ${alignClass(
                    c.align,
                  )} ${
                    sortable
                      ? "cursor-pointer hover:text-zinc-900"
                      : "cursor-default"
                  } ${activeSort ? "text-zinc-900" : ""}`}
                >
                  {c.label}
                  {activeSort && <span>{sort?.dir === "asc" ? "▲" : "▼"}</span>}
                </button>
              );
            })}
          </div>

          {/* Body */}
          <div ref={parentRef} className="h-[68vh] overflow-y-auto">
            {items.length === 0 ? (
              <div className="flex h-40 items-center justify-center text-sm text-zinc-500">
                {isError ? "שגיאה בטעינת הנתונים" : "אין תוצאות"}
              </div>
            ) : (
              <div
                style={{ height: virtualizer.getTotalSize(), position: "relative" }}
              >
                {virtualItems.map((vi) => {
                  const l = items[vi.index];
                  const href = l.listingId
                    ? `/listings/${encodeURIComponent(l.listingId)}`
                    : undefined;
                  const inner = (
                    <div
                      className="grid h-full items-center text-sm text-zinc-700"
                      style={{ gridTemplateColumns: GRID }}
                    >
                      {COLUMNS.map((c) => (
                        <div
                          key={c.key}
                          className={
                            c.cell ?? `truncate px-3 ${alignClass(c.align)}`
                          }
                        >
                          {c.render(l)}
                        </div>
                      ))}
                    </div>
                  );
                  const style = {
                    position: "absolute" as const,
                    top: 0,
                    insetInlineStart: 0,
                    width: "100%",
                    height: ROW_HEIGHT,
                    transform: `translateY(${vi.start}px)`,
                  };
                  return href ? (
                    <Link
                      key={l.id}
                      href={href}
                      scroll={false}
                      style={style}
                      className="block border-b border-zinc-100 hover:bg-zinc-50"
                    >
                      {inner}
                    </Link>
                  ) : (
                    <div
                      key={l.id}
                      style={style}
                      className="block border-b border-zinc-100"
                    >
                      {inner}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {isFetchingNextPage && (
        <div className="border-t border-zinc-100 py-2 text-center text-xs text-zinc-500">
          טוען עוד…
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
