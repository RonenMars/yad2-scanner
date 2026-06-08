"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CommentField, FollowUpField } from "@/components/listings/meta-fields";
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
 * change) plus a ✎ popover for the comment and follow-up date. Rows are wrapped
 * in a navigating <Link>, so the root stops click propagation / default to keep
 * editing from opening the drawer. The popover is portaled to <body> to escape
 * the virtualized row's `transform` + overflow clipping.
 */
export function StatusCell({ listing }: { listing: Listing }) {
  const { save, pending } = useMetaSaver();
  const btnRef = useRef<HTMLButtonElement>(null);

  // Local draft, re-seeded when the row is recycled onto a different listing.
  const [status, setStatus] = useState<ListingStatus>(listing.status);
  const [comment, setComment] = useState(listing.comment ?? "");
  const [followUp, setFollowUp] = useState(toDateTimeLocal(listing.followUpAt));
  const [lastId, setLastId] = useState(listing.listingId);
  if (listing.listingId !== lastId) {
    setLastId(listing.listingId);
    setStatus(listing.status);
    setComment(listing.comment ?? "");
    setFollowUp(toDateTimeLocal(listing.followUpAt));
  }

  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const listingId = listing.listingId;
  if (!listingId) return <span className="text-zinc-300">—</span>;

  const opt = statusOption(status);
  const showDate = DATE_SENSITIVE.has(status);

  const persist = (next: {
    status: ListingStatus;
    comment: string;
    followUp: string;
  }) =>
    save({
      listingId,
      status: next.status,
      comment: next.comment.trim() || null,
      followUpAt: DATE_SENSITIVE.has(next.status)
        ? next.followUp || null
        : null,
    });

  const onStatusChange = (value: ListingStatus) => {
    setStatus(value);
    persist({ status: value, comment, followUp });
  };

  const openPopover = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setCoords({ top: r.bottom + 4, left: r.left });
    setOpen(true);
  };

  const onPopoverSave = async () => {
    await persist({ status, comment, followUp });
    setOpen(false);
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

      <button
        ref={btnRef}
        type="button"
        onClick={openPopover}
        aria-label="עריכת הערה ותאריך"
        className="shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
      >
        ✎
      </button>

      {showDate && listing.followUpAt && (
        <span className="truncate text-[10px] text-zinc-500">
          {formatFollowUp(listing.followUpAt)}
        </span>
      )}

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-50"
              onClick={() => setOpen(false)}
              aria-hidden
            />
            <div
              role="dialog"
              aria-modal="true"
              dir="rtl"
              style={{ top: coords.top, left: coords.left }}
              className="fixed z-50 w-64 space-y-2 rounded-lg border border-zinc-200 bg-white p-3 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              {showDate && (
                <FollowUpField value={followUp} onChange={setFollowUp} />
              )}
              <CommentField value={comment} onChange={setComment} />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-md border border-zinc-300 px-2 py-1 text-xs text-zinc-600 hover:bg-zinc-100"
                >
                  ביטול
                </button>
                <button
                  type="button"
                  onClick={onPopoverSave}
                  disabled={pending}
                  className="rounded-md bg-zinc-900 px-2 py-1 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
                >
                  {pending ? "שומר…" : "שמירה"}
                </button>
              </div>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}
