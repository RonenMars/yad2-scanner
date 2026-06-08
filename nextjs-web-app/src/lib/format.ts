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
