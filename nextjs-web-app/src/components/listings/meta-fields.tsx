"use client";

import {
  STATUS_OPTIONS,
  statusOption,
  type ListingStatus,
} from "@/lib/listing-status";

/**
 * Presentational form fields for editing a listing's tracking meta, shared by
 * the drawer editor and the table's inline popover so the markup/styling stays
 * in one place. Each is controlled and side-effect-free; the parent owns state.
 */

const LABEL = "flex flex-col gap-1 text-xs text-zinc-500";
const CONTROL =
  "rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm text-zinc-900";

export function StatusField({
  value,
  onChange,
  disabled,
}: {
  value: ListingStatus;
  onChange: (v: ListingStatus) => void;
  disabled?: boolean;
}) {
  return (
    <label className={LABEL}>
      סטטוס
      <select
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value as ListingStatus)}
        className={`rounded-md border px-2 py-1.5 text-sm font-medium ${statusOption(value).chipClass}`}
      >
        {STATUS_OPTIONS.map((o) => (
          <option key={o.value} value={o.value} className={o.chipClass}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FollowUpField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className={LABEL}>
      תאריך ושעה
      <input
        type="datetime-local"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={CONTROL}
      />
    </label>
  );
}

export function CommentField({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className={LABEL}>
      הערות
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={3}
        placeholder="הוסף הערה…"
        className={`resize-y ${CONTROL}`}
      />
    </label>
  );
}
