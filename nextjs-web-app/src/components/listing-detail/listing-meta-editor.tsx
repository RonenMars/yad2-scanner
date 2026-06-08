"use client";

import { useState } from "react";

import {
  CommentField,
  FollowUpField,
  StatusField,
} from "@/components/listings/meta-fields";
import { useMetaSaver } from "@/components/listings/use-meta-saver";
import { toDateTimeLocal } from "@/lib/format";
import { DATE_SENSITIVE, type ListingStatus } from "@/lib/listing-status";
import type { Listing } from "@/lib/types";

/** Full status / comment / follow-up editor shown inside the listing drawer. */
export function ListingMetaEditor({ listing }: { listing: Listing }) {
  const { save, pending, error } = useMetaSaver();

  const [status, setStatus] = useState<ListingStatus>(listing.status);
  const [comment, setComment] = useState(listing.comment ?? "");
  const [followUp, setFollowUp] = useState(toDateTimeLocal(listing.followUpAt));
  const [saved, setSaved] = useState(false);
  // Last-saved snapshot. The drawer's `listing` prop is server-rendered and
  // won't update after a save, so dirty/saved state tracks this local baseline.
  const [baseline, setBaseline] = useState({
    status: listing.status,
    comment: listing.comment ?? "",
    followUp: toDateTimeLocal(listing.followUpAt),
  });

  const showDate = DATE_SENSITIVE.has(status);
  const dirty =
    status !== baseline.status ||
    (comment.trim() || null) !== (baseline.comment.trim() || null) ||
    (showDate ? followUp : "") !==
      (DATE_SENSITIVE.has(baseline.status) ? baseline.followUp : "");

  if (!listing.listingId) return null;
  const listingId = listing.listingId;

  const onSave = async () => {
    setSaved(false);
    const result = await save({
      listingId,
      status,
      comment: comment.trim() || null,
      followUpAt: showDate ? followUp || null : null,
    });
    if (result) {
      setBaseline({ status, comment, followUp: showDate ? followUp : "" });
      setSaved(true);
    }
  };

  return (
    <section className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50/60 p-4">
      <h3 className="text-sm font-semibold text-zinc-700">מעקב</h3>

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

      <CommentField
        value={comment}
        onChange={(v) => {
          setComment(v);
          setSaved(false);
        }}
      />

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onSave}
          disabled={pending || !dirty}
          className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
        >
          {pending ? "שומר…" : "שמירה"}
        </button>
        {error && <span className="text-xs text-red-600">{error}</span>}
        {saved && !error && !dirty && (
          <span className="text-xs text-emerald-600">נשמר ✓</span>
        )}
      </div>
    </section>
  );
}
