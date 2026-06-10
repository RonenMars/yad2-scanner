/** Hebrew/ILS display formatting helpers (RTL-friendly). */

const ils = new Intl.NumberFormat("he-IL", {
  style: "currency",
  currency: "ILS",
  maximumFractionDigits: 0,
});

const decimal = new Intl.NumberFormat("he-IL");

/** "₪7,200" — or "—" when no price. */
export function formatPrice(price: number | null | undefined): string {
  return price == null ? "—" : ils.format(price);
}

/** Signed percent, e.g. "+3.2%" / "-1.5%" — or "—" when null. */
export function formatPercent(pct: number | null | undefined): string {
  if (pct == null) return "—";
  const sign = pct > 0 ? "+" : "";
  return `${sign}${decimal.format(pct)}%`;
}

/** Plain integer with thousands separators, or "—". */
export function formatNumber(n: number | null | undefined): string {
  return n == null ? "—" : decimal.format(n);
}

/** Rooms like "3.5", trimming a trailing ".0"; "—" when null. */
export function formatRooms(rooms: number | null | undefined): string {
  if (rooms == null) return "—";
  return Number.isInteger(rooms) ? String(rooms) : rooms.toFixed(1);
}

/** "85 מ״ר" or "—". */
export function formatSqm(sqm: number | null | undefined): string {
  return sqm == null ? "—" : `${decimal.format(sqm)} מ״ר`;
}

const dateTime = new Intl.DateTimeFormat("he-IL", {
  day: "numeric",
  month: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/**
 * A stored follow-up timestamp ("YYYY-MM-DD HH:mm:ss") rendered for display,
 * e.g. "10.6, 18:00"; "" when absent. Treated as wall-clock local time.
 */
export function formatFollowUp(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value.replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? "" : dateTime.format(d);
}

/**
 * Normalize a stored timestamp to a `<input type="datetime-local">` value
 * (`YYYY-MM-DDTHH:mm`); "" when absent.
 */
export function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return "";
  return value.replace(" ", "T").slice(0, 16);
}

/**
 * A UTC ISO timestamp (e.g. a reminder's `scheduledAt`) rendered in the
 * browser's local timezone as a `<input type="datetime-local">` value.
 * Unlike `toDateTimeLocal`, this converts the instant — not just the string.
 */
export function isoToDateTimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}`
  );
}

/**
 * A local `<input type="datetime-local">` value converted to a full UTC ISO
 * timestamp, so the dispatcher's `::timestamptz <= now()` comparison is exact
 * regardless of server timezone; "" when invalid.
 */
export function dateTimeLocalToIso(value: string): string {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/** A UTC ISO timestamp rendered for display, e.g. "11.6, 14:30"; "" when invalid. */
export function formatReminderTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : dateTime.format(d);
}
