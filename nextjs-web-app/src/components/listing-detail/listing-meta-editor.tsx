"use client";

import { useState } from "react";

import { CommentThread } from "@/components/listings/comment-thread";
import { FollowUpField, StatusField } from "@/components/listings/meta-fields";
import { useMetaSaver } from "@/components/listings/use-meta-saver";
import { toDateTimeLocal } from "@/lib/format";
import { DATE_SENSITIVE, type ListingStatus } from "@/lib/listing-status";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

/** Status / follow-up / comments editor shown inside the listing drawer. */
export function ListingMetaEditor({ listing }: { listing: Listing }) {
  const { save, pending, error } = useMetaSaver();

  const [status, setStatus] = useState<ListingStatus>(listing.status);
  const [followUp, setFollowUp] = useState(toDateTimeLocal(listing.followUpAt));
  const [saved, setSaved] = useState(false);
  // Last-saved snapshot. The drawer's `listing` prop is server-rendered and
  // won't update after a save, so dirty/saved state tracks this local baseline.
  const [baseline, setBaseline] = useState({
    status: listing.status,
    followUp: toDateTimeLocal(listing.followUpAt),
  });

  const showDate = DATE_SENSITIVE.has(status);
  const dirty =
    status !== baseline.status ||
    (showDate ? followUp : "") !==
      (DATE_SENSITIVE.has(baseline.status) ? baseline.followUp : "");

  if (!listing.listingId) return null;
  const listingId = listing.listingId;

  const onSave = async () => {
    setSaved(false);
    const result = await save({
      listingId,
      status,
      followUpAt: showDate ? followUp || null : null,
    });
    if (result) {
      setBaseline({ status, followUp: showDate ? followUp : "" });
      setSaved(true);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface-raised/60 p-4">
      <h3 className="text-sm font-semibold text-muted">{HE.meta.tracking}</h3>

      <div className="space-y-1">
        <h4 className="text-xs font-medium text-muted">{HE.meta.notes}</h4>
        <CommentThread listing={listing} autoFocus={listing.comments.length === 0} />
      </div>

      <StatusField
        value={status}
        onChange={(v) => {
          setStatus(v);
          setSaved(false);
        }}
      />

      {showDate && (
        <FollowUpField
          value={followUp}
          onChange={(v) => {
            setFollowUp(v);
            setSaved(false);
          }}
        />
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onSave}
          disabled={pending || !dirty}
          className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover transition-colors disabled:opacity-40"
        >
          {pending ? HE.meta.saving : HE.meta.save}
        </button>
        {error && <span className="text-xs text-danger">{error}</span>}
        {saved && !error && !dirty && (
          <span className="text-xs text-success">{HE.meta.saved}</span>
        )}
      </div>
    </section>
  );
}
