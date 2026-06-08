/**
 * Per-listing tracking statuses for the apartment hunt. Single source of truth
 * for the value union, Hebrew labels, and chip colors — reused by the table,
 * the drawer editor, and the status filter. Stored in `listing_user_meta.status`.
 */

export const LISTING_STATUSES = [
  "pending",
  "irrelevant",
  "no-answer",
  "call-again-later",
  "visit-scheduled",
  "offer-proposed",
] as const;

export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const DEFAULT_STATUS: ListingStatus = "pending";

/** Statuses that carry a follow-up date+time (`listing_user_meta.follow_up_at`). */
export const DATE_SENSITIVE: ReadonlySet<ListingStatus> = new Set([
  "call-again-later",
  "visit-scheduled",
]);

export interface StatusOption {
  value: ListingStatus;
  label: string;
  /** Tailwind classes for the colored chip (bg + text + border). */
  chipClass: string;
}

/** Ordered for display in dropdowns. */
export const STATUS_OPTIONS: readonly StatusOption[] = [
  { value: "pending", label: "ממתין", chipClass: "bg-zinc-100 text-zinc-600 border-zinc-200" },
  { value: "irrelevant", label: "לא רלוונטי", chipClass: "bg-zinc-200 text-zinc-500 border-zinc-300" },
  { value: "no-answer", label: "אין מענה", chipClass: "bg-amber-100 text-amber-800 border-amber-200" },
  { value: "call-again-later", label: "להתקשר שוב", chipClass: "bg-blue-100 text-blue-800 border-blue-200" },
  { value: "visit-scheduled", label: "ביקור נקבע", chipClass: "bg-violet-100 text-violet-800 border-violet-200" },
  { value: "offer-proposed", label: "הוגשה הצעה", chipClass: "bg-emerald-100 text-emerald-800 border-emerald-200" },
];

const OPTION_BY_VALUE = new Map(STATUS_OPTIONS.map((o) => [o.value, o]));

export function isListingStatus(v: unknown): v is ListingStatus {
  return typeof v === "string" && OPTION_BY_VALUE.has(v as ListingStatus);
}

/** Coerce an arbitrary stored value to a valid status (defaults to pending). */
export function toListingStatus(v: unknown): ListingStatus {
  return isListingStatus(v) ? v : DEFAULT_STATUS;
}

export function statusOption(v: ListingStatus): StatusOption {
  return OPTION_BY_VALUE.get(v) ?? STATUS_OPTIONS[0];
}

export function statusLabel(v: ListingStatus): string {
  return statusOption(v).label;
}
