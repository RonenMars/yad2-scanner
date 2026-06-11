import { FEATURE_COLUMNS, type AmenityKey } from "@/lib/features";
import { isListingStatus } from "@/lib/listing-status";
import type {
  ListingFilters,
  ListingSort,
  ListingsQuery,
  SortDir,
  SortField,
} from "@/lib/types";

/**
 * Shared (de)serialization of listing filters + sort to URL query params, used
 * by the listings page (RSC), the /api/listings route handler, and the client
 * explorer — one source of truth so SSR and client refetch always agree.
 */

const SORT_FIELDS: SortField[] = [
  "price",
  "rooms",
  "sqm",
  "dateFound",
  "lastSeen",
];
const AMENITY_KEYS = new Set<string>(FEATURE_COLUMNS.map((c) => c.key));

function num(v: string | null): number | undefined {
  if (v == null || v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

export function parseListingFilters(sp: URLSearchParams): ListingFilters {
  const filters: ListingFilters = {};
  const city = sp.get("city");
  const neighborhood = sp.get("neighborhood");
  const propertyType = sp.get("propertyType");
  if (city) filters.city = city;
  if (neighborhood) filters.neighborhood = neighborhood;
  if (propertyType) filters.propertyType = propertyType;

  const set = (k: keyof ListingFilters, v: number | undefined) => {
    if (v !== undefined) (filters[k] as number) = v;
  };
  set("minPrice", num(sp.get("minPrice")));
  set("maxPrice", num(sp.get("maxPrice")));
  set("minRooms", num(sp.get("minRooms")));
  set("maxRooms", num(sp.get("maxRooms")));
  set("minSqm", num(sp.get("minSqm")));
  set("maxSqm", num(sp.get("maxSqm")));

  if (sp.get("mamad") === "1") filters.mamad = true;

  const amenities = (sp.get("amenities") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is AmenityKey => AMENITY_KEYS.has(s));
  if (amenities.length) filters.amenities = amenities;

  const status = (sp.get("status") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(isListingStatus);
  if (status.length) filters.status = status;

  if (sp.get("removed") === "1") filters.removed = true;

  return filters;
}

export function parseListingSort(sp: URLSearchParams): ListingSort | undefined {
  const field = sp.get("sort");
  if (!field || !SORT_FIELDS.includes(field as SortField)) return undefined;
  const dir: SortDir = sp.get("dir") === "asc" ? "asc" : "desc";
  return { field: field as SortField, dir };
}

/** Full query for the data layer (filters + sort + cursor + limit). */
export function parseListingsQuery(sp: URLSearchParams): ListingsQuery {
  return {
    filters: parseListingFilters(sp),
    sort: parseListingSort(sp),
    cursor: sp.get("cursor"),
    limit: num(sp.get("limit")),
  };
}

/**
 * Serialize filters + sort into a URLSearchParams (omitting empty values).
 * Cursor is intentionally excluded — it's a per-page concern, not shared state.
 */
export function buildListingParams(
  filters: ListingFilters,
  sort?: ListingSort,
): URLSearchParams {
  const sp = new URLSearchParams();
  if (filters.city) sp.set("city", filters.city);
  if (filters.neighborhood) sp.set("neighborhood", filters.neighborhood);
  if (filters.propertyType) sp.set("propertyType", filters.propertyType);
  if (filters.minPrice != null) sp.set("minPrice", String(filters.minPrice));
  if (filters.maxPrice != null) sp.set("maxPrice", String(filters.maxPrice));
  if (filters.minRooms != null) sp.set("minRooms", String(filters.minRooms));
  if (filters.maxRooms != null) sp.set("maxRooms", String(filters.maxRooms));
  if (filters.minSqm != null) sp.set("minSqm", String(filters.minSqm));
  if (filters.maxSqm != null) sp.set("maxSqm", String(filters.maxSqm));
  if (filters.mamad) sp.set("mamad", "1");
  if (filters.amenities?.length) sp.set("amenities", filters.amenities.join(","));
  if (filters.status?.length) sp.set("status", filters.status.join(","));
  if (filters.removed) sp.set("removed", "1");
  if (sort) {
    sp.set("sort", sort.field);
    sp.set("dir", sort.dir);
  }
  return sp;
}
