"use client";

import { useState } from "react";

import { useMetaSaver } from "@/components/listings/use-meta-saver";
import { formatFollowUp, toDateTimeLocal } from "@/lib/format";
import {
  DATE_SENSITIVE,
  STATUS_OPTIONS,
  statusOption,
  type ListingStatus,
} from "@/lib/listing-status";
import type { Listing } from "@/lib/types";

/**
 * Inline status editor for a table row: a colored status dropdown (saves on
 * change) and, for date-sensitive statuses, the follow-up date. Comments live in
 * their own column (see the הערות column / MetaPopover). The row is wrapped in a
 * navigating <Link>, so the root stops click propagation / default to keep the
 * dropdown from opening the drawer.
 */
export function StatusCell({ listing }: { listing: Listing }) {
  const { save, pending } = useMetaSaver();

  // Local status draft, re-seeded when the row is recycled onto a different
  // listing. Comment/follow-up state lives inside MetaPopover.
  const [status, setStatus] = useState<ListingStatus>(listing.status);
  const [lastId, setLastId] = useState(listing.listingId);
  if (listing.listingId !== lastId) {
    setLastId(listing.listingId);
    setStatus(listing.status);
  }

  const listingId = listing.listingId;
  if (!listingId) return <span className="text-zinc-300">—</span>;

  const opt = statusOption(status);
  const showDate = DATE_SENSITIVE.has(status);

  const onStatusChange = (value: ListingStatus) => {
    setStatus(value);
    save({
      listingId,
      status: value,
      followUpAt: DATE_SENSITIVE.has(value)
        ? toDateTimeLocal(listing.followUpAt) || null
        : null,
    });
  };

  // Stop the row's <Link> from navigating when interacting with the controls.
  const swallow = (e: React.SyntheticEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  return (
    <div
      className="flex items-center gap-1"
      onClick={swallow}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <select
        value={status}
        disabled={pending}
        onChange={(e) => onStatusChange(e.target.value as ListingStatus)}
        className={`max-w-full rounded-full border px-2 py-0.5 text-xs font-medium ${opt.chipClass}`}
        aria-label="סטטוס"
      >
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value} className={o.chipClass}>
            {o.label}
          </option>
        ))}
      </select>

      {showDate && listing.followUpAt && (
        <span className="truncate text-[10px] text-zinc-500">
          {formatFollowUp(listing.followUpAt)}
        </span>
      )}
    </div>
  );
}
