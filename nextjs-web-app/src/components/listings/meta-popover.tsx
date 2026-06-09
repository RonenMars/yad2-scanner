"use client";

import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { CommentThread } from "@/components/listings/comment-thread";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

/**
 * A clickable trigger that opens a portaled popover hosting the listing's
 * comment thread. On mobile (<768px) it opens full-screen; on desktop it
 * opens as a positioned popover near the trigger. Portaled to <body> to
 * escape the virtualized row's `transform` + overflow.
 */
export function MetaPopover({
  listing,
  ariaLabel,
  className,
  autoFocusInput,
  children,
}: {
  listing: Listing;
  ariaLabel: string;
  className?: string;
  autoFocusInput?: boolean;
  children: ReactNode;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });

  const openPopover = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const isMobile = window.innerWidth < 768;
    setMobile(isMobile);
    if (!isMobile) {
      const r = btnRef.current?.getBoundingClientRect();
      if (r) setCoords({ top: r.bottom + 4, left: r.left });
    }
    setOpen(true);
  };

  const close = () => setOpen(false);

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
          mobile ? (
            // Full-screen sheet on mobile
            <div
              role="dialog"
              aria-modal="true"
              dir="rtl"
              className="fixed inset-0 z-50 flex flex-col bg-surface"
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-muted">{HE.meta.notes}</h3>
                <button
                  type="button"
                  onClick={close}
                  aria-label={HE.meta.close}
                  className="rounded p-1.5 text-faint hover:bg-surface-raised hover:text-muted transition-colors"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4">
                <CommentThread listing={listing} autoFocus={autoFocusInput} />
              </div>
            </div>
          ) : (
            // Positioned popover on desktop
            <>
              <div
                className="fixed inset-0 z-50"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  close();
                }}
                aria-hidden
              />
              <div
                role="dialog"
                aria-modal="true"
                dir="rtl"
                style={{ top: coords.top, left: coords.left }}
                className="fixed z-50 w-72 rounded-lg border border-border bg-surface p-3 shadow-xl"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-muted">{HE.meta.notes}</h3>
                  <button
                    type="button"
                    onClick={close}
                    aria-label={HE.meta.close}
                    className="rounded p-1 text-faint hover:bg-surface-raised hover:text-muted transition-colors"
                  >
                    ✕
                  </button>
                </div>
                <CommentThread listing={listing} autoFocus={autoFocusInput} />
              </div>
            </>
          ),
          document.body,
        )}
    </>
  );
}
