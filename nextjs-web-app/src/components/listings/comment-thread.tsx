"use client";

import { useEffect, useRef, useState } from "react";

import { useMetaSaver } from "@/components/listings/use-meta-saver";
import { formatCommentDate } from "@/lib/format-comment-date";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

/**
 * The comment thread for a listing: a box to add a comment plus the existing
 * comments newest-first, each with a Facebook-style relative timestamp and a ✕
 * to delete. Adds/deletes save immediately and patch the React Query cache, so
 * `listing.comments` reflects the latest on the next render. Shared by the
 * table's inline popover and the drawer editor.
 */
export function CommentThread({
  listing,
  autoFocus,
}: {
  listing: Listing;
  autoFocus?: boolean;
}) {
  const { addComment, removeComment, pending, error } = useMetaSaver();
  const [draft, setDraft] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (autoFocus) textareaRef.current?.focus();
  }, [autoFocus]);

  const listingId = listing.listingId;
  if (!listingId) return null;

  // Newest first for display; the stored thread is oldest → newest.
  const comments = [...listing.comments].reverse();

  const onAdd = async () => {
    const body = draft.trim();
    if (!body) return;
    const result = await addComment(listingId, body);
    if (result) setDraft("");
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-col gap-1">
        <textarea
          ref={textareaRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          rows={2}
          placeholder={HE.meta.addNotePlaceholder}
          className="resize-y rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900"
        />
        <div className="flex items-center justify-between gap-2">
          {error ? (
            <span className="text-xs text-red-600">{error}</span>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onAdd}
            disabled={pending || !draft.trim()}
            className="rounded-md bg-zinc-900 px-2 py-1 text-xs font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
          >
            {HE.meta.add}
          </button>
        </div>
      </div>

      {comments.length > 0 && (
        <ul className="max-h-60 space-y-1.5 overflow-y-auto">
          {comments.map((c) => (
            <li
              key={c.id}
              className="group rounded-md bg-zinc-50 px-2 py-1.5 text-sm text-zinc-800"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="whitespace-pre-wrap break-words">{c.body}</p>
                <button
                  type="button"
                  onClick={() => removeComment(listingId, c.id)}
                  disabled={pending || c.id === "legacy"}
                  aria-label={HE.meta.deleteNote}
                  className="shrink-0 rounded p-0.5 text-zinc-300 hover:bg-zinc-200 hover:text-zinc-700 disabled:opacity-0"
                >
                  ✕
                </button>
              </div>
              <time className="text-[10px] text-zinc-400">
                {formatCommentDate(c.createdAt)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
