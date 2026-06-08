"use client";

import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { CommentThread } from "@/components/listings/comment-thread";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

/**
 * A clickable trigger that opens a portaled popover hosting the listing's
 * comment thread. Shared by the inline status cell's ✎ button and the comments
 * column, so comments can be managed from either. Rows are wrapped in a
 * navigating <Link>, so the trigger stops click propagation / default to keep
 * editing from opening the drawer. The popover is portaled to <body> to escape
 * the virtualized row's `transform` + overflow.
 */
export function MetaPopover({
  listing,
  ariaLabel,
  className,
  children,
}: {
  listing: Listing;
  ariaLabel: string;
  className?: string;
  children: ReactNode;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  // Stop the row's <Link> from navigating when opening the popover.
  const openPopover = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setCoords({ top: r.bottom + 4, left: r.left });
    setOpen(true);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={openPopover}
        onMouseDown={(e) => e.stopPropagation()}
        aria-label={ariaLabel}
        className={className}
      >
        {children}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-50"
              // Portaled events bubble through the React tree, so without
              // swallowing this the outside-click would also reach the row's
              // <Link>. First click just closes the popover.
              onMouseDown={(e) => {
                e.stopPropagation();
                e.preventDefault();
              }}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                setOpen(false);
              }}
              aria-hidden
            />
            <div
              role="dialog"
              aria-modal="true"
              dir="rtl"
              style={{ top: coords.top, left: coords.left }}
              className="fixed z-50 w-72 rounded-lg border border-zinc-200 bg-white p-3 shadow-xl"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-zinc-700">{HE.meta.notes}</h3>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label={HE.meta.close}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                >
                  ✕
                </button>
              </div>
              <CommentThread listing={listing} />
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
