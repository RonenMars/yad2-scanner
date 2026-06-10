"use client";

import { useState } from "react";

import { CommentThread } from "@/components/listings/comment-thread";
import { FollowUpField, StatusField } from "@/components/listings/meta-fields";
import { NotificationThread } from "@/components/listings/notification-thread";
import { ReminderProposalDialog } from "@/components/listings/reminder-proposal-dialog";
import { useMetaSaver } from "@/components/listings/use-meta-saver";
import { toDateTimeLocal } from "@/lib/format";
import {
  DATE_SENSITIVE,
  REMINDER_PROPOSAL_STATUSES,
  type ListingStatus,
} from "@/lib/listing-status";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

/** Status / follow-up / comments editor shown inside the listing drawer. */
export const ListingMetaEditor = ({ listing }: { listing: Listing }) => {
  const { save, addNotification, pending, error } = useMetaSaver();

  const [status, setStatus] = useState<ListingStatus>(listing.status);
  const [followUp, setFollowUp] = useState(toDateTimeLocal(listing.followUpAt));
  const [saved, setSaved] = useState(false);
  const [showProposal, setShowProposal] = useState(false);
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
      if (REMINDER_PROPOSAL_STATUSES.has(status)) setShowProposal(true);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface-raised/60 p-4">
      <h3 className="text-sm font-semibold text-muted">{HE.meta.tracking}</h3>

      <div className="space-y-1">
        <h4 className="text-xs font-medium text-muted">{HE.meta.notes}</h4>
        <CommentThread autoFocus={listing.comments.length === 0} listing={listing} />
      </div>

      <div className="space-y-1">
        <h4 className="text-xs font-medium text-muted">{HE.reminder.heading}</h4>
        <NotificationThread listing={listing} />
      </div>

      <StatusField
        onChange={(v) => {
          setStatus(v);
          setSaved(false);
        }}
        value={status}
      />

      {showDate ? <FollowUpField
          onChange={(v) => {
            setFollowUp(v);
            setSaved(false);
          }}
          value={followUp}
        /> : null}

      <div className="flex items-center gap-3">
        <button
          className="rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover transition-colors disabled:opacity-40"
          disabled={pending || !dirty}
          onClick={onSave}
          type="button"
        >
          {pending ? HE.meta.saving : HE.meta.save}
        </button>
        {error ? <span className="text-xs text-danger">{error}</span> : null}
        {saved && !error && !dirty ? <span className="text-xs text-success">{HE.meta.saved}</span> : null}
      </div>

      {showProposal ? <ReminderProposalDialog
          listing={listing}
          onSkip={() => setShowProposal(false)}
          onSubmit={async (data) => {
            await addNotification(listingId, {
              ...data,
              listingUrl: listing.listingUrl,
            });
            setShowProposal(false);
          }}
        /> : null}
    </section>
  );
}
