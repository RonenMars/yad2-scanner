"use client";

import { useState } from "react";
import { createPortal } from "react-dom";

import { dateTimeLocalToIso, isoToDateTimeLocal } from "@/lib/format";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

const CONTROL =
  "rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-foreground placeholder:text-faint focus:outline-none focus:ring-2 focus:ring-accent";

/**
 * Full-screen portaled modal proposing a reminder right after a status change
 * to a `REMINDER_PROPOSAL_STATUSES` value. Pre-fills tomorrow at the same
 * time and a "call {address}" message; the parent persists on submit.
 */
export const ReminderProposalDialog = ({
  listing,
  onSubmit,
  onSkip,
}: {
  listing: Listing;
  onSubmit: (data: {
    message: string;
    scheduledAt: string;
    includeLink: boolean;
  }) => void;
  onSkip: () => void;
}) => {
  const place = [listing.address, listing.neighborhood]
    .filter(Boolean)
    .join(", ");
  const [message, setMessage] = useState(HE.reminder.callPrefill(place));
  const [scheduledAt, setScheduledAt] = useState(() =>
    isoToDateTimeLocal(new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()),
  );
  const [includeLink, setIncludeLink] = useState(true);

  if (typeof document === "undefined") return null;

  const valid = message.trim() && dateTimeLocalToIso(scheduledAt);

  return createPortal(
    <div
      aria-modal="true"
      className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4"
      dir="rtl"
      onClick={(e) => e.stopPropagation()}
      // Portals bubble through the REACT tree — keep keystrokes from
      // reaching the table row's open-listing handler.
      onKeyDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      role="dialog"
    >
      <div className="w-full max-w-sm space-y-3 rounded-lg border border-border bg-surface p-4 shadow-xl">
        <h3 className="text-sm font-semibold text-foreground">
          {HE.reminder.proposalTitle}
        </h3>

        <label className="flex flex-col gap-1 text-xs text-muted">
          {HE.meta.dateAndTime}
          <input
            className={CONTROL}
            onChange={(e) => setScheduledAt(e.target.value)}
            type="datetime-local"
            value={scheduledAt}
          />
        </label>

        <textarea
          aria-label={HE.reminder.messagePlaceholder}
          className={`w-full resize-y ${CONTROL}`}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          value={message}
        />

        <label className="flex items-center gap-1.5 text-xs text-muted">
          <input
            checked={includeLink}
            onChange={(e) => setIncludeLink(e.target.checked)}
            type="checkbox"
          />
          {HE.reminder.includeLink}
        </label>

        <div className="flex items-center justify-end gap-2">
          <button
            className="rounded-md px-3 py-2 text-sm text-muted hover:text-foreground transition-colors"
            onClick={onSkip}
            type="button"
          >
            {HE.reminder.skip}
          </button>
          <button
            className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover transition-colors disabled:opacity-40"
            disabled={!valid}
            onClick={() =>
              onSubmit({
                message: message.trim(),
                scheduledAt: dateTimeLocalToIso(scheduledAt),
                includeLink,
              })
            }
            type="button"
          >
            {HE.reminder.create}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
