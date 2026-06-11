"use client";

import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { NotificationThread } from "@/components/listings/notification-thread";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

/**
 * A clickable trigger that opens a portaled popover hosting the listing's
 * reminder thread. On mobile (<768px) it opens full-screen; on desktop it
 * opens as a positioned popover near the trigger. Portaled to <body> to
 * escape the virtualized row's `transform` + overflow. Mirrors MetaPopover.
 */
export const NotificationPopover = ({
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
}) => {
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
        aria-label={ariaLabel}
        className={className}
        onClick={openPopover}
        onMouseDown={(e) => e.stopPropagation()}
        ref={btnRef}
        type="button"
      >
        {children}
      </button>

      {open &&
        typeof document !== "undefined" ? createPortal(
          mobile ? (
            // Full-screen sheet on mobile
            <div
              aria-modal="true"
              className="fixed inset-0 z-50 flex flex-col bg-surface"
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
              // Portals bubble through the REACT tree, so keystrokes in the
              // form would reach the table row and Space/Enter would open the
              // listing.
              onKeyDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              role="dialog"
            >
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <h3 className="text-sm font-semibold text-muted">{HE.reminder.heading}</h3>
                <button
                  aria-label={HE.meta.close}
                  className="rounded p-1.5 text-faint hover:bg-surface-raised hover:text-muted transition-colors"
                  onClick={close}
                  type="button"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4">
                <NotificationThread autoFocus={autoFocusInput} listing={listing} />
              </div>
            </div>
          ) : (
            // Positioned popover on desktop
            <>
              <div
                aria-hidden
                className="fixed inset-0 z-50"
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  close();
                }}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
              />
              <div
                aria-modal="true"
                className="fixed z-50 w-72 rounded-lg border border-border bg-surface p-3 shadow-xl"
                dir="rtl"
                onClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                role="dialog"
                style={{ top: coords.top, left: coords.left }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-muted">{HE.reminder.heading}</h3>
                  <button
                    aria-label={HE.meta.close}
                    className="rounded p-1 text-faint hover:bg-surface-raised hover:text-muted transition-colors"
                    onClick={close}
                    type="button"
                  >
                    ✕
                  </button>
                </div>
                <NotificationThread autoFocus={autoFocusInput} listing={listing} />
              </div>
            </>
          ),
          document.body,
        ) : null}
    </>
  );
}
