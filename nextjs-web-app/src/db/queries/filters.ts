import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  max,
  min,
  or,
  sql,
  type SQL,
} from "drizzle-orm";

import { db } from "@/db/client";
import { listings } from "@/db/schema";
import { listingUserMeta } from "@/db/schema.app";
import { MAMAD_SYNONYMS, synonymsFor } from "@/lib/features";
import { DEFAULT_STATUS } from "@/lib/listing-status";
import type { FilterFacets, ListingFilters } from "@/lib/types";

/**
 * SQL predicate: the listing's `features` JSONB array contains an element
 * matching any of `syns` (substring match). Mirrors `filters.py:_has_feature`,
 * evaluated server-side so amenity filters work without loading every row.
 */
function amenityMatch(syns: readonly string[]): SQL {
  const likes = syns.map((s) => sql`elem LIKE ${"%" + s + "%"}`);
  return sql`exists (select 1 from jsonb_array_elements_text(${listings.features}) as elem where ${sql.join(
    likes,
    sql` or `,
  )})`;
}

/** Build the WHERE conditions for a set of listing filters (AND-combined). */
export function buildFilterConditions(filters: ListingFilters): SQL[] {
  const conds: SQL[] = [];

  // Active vs. removed is a view mode, not an optional filter: every query
  // shows exactly one of the two sets, active by default.
  conds.push(
    filters.removed
      ? (isNotNull(listings.removedAt) as SQL)
      : (isNull(listings.removedAt) as SQL),
  );

  if (filters.city) conds.push(eq(listings.city, filters.city));
  if (filters.neighborhood)
    conds.push(eq(listings.neighborhood, filters.neighborhood));
  if (filters.propertyType)
    conds.push(eq(listings.propertyType, filters.propertyType));

  if (filters.minPrice != null) conds.push(gte(listings.price, filters.minPrice));
  if (filters.maxPrice != null) conds.push(lte(listings.price, filters.maxPrice));
  if (filters.minRooms != null) conds.push(gte(listings.rooms, filters.minRooms));
  if (filters.maxRooms != null) conds.push(lte(listings.rooms, filters.maxRooms));
  if (filters.minSqm != null) conds.push(gte(listings.sqm, filters.minSqm));
  if (filters.maxSqm != null) conds.push(lte(listings.sqm, filters.maxSqm));

  if (filters.mamad) conds.push(amenityMatch(MAMAD_SYNONYMS));
  for (const key of filters.amenities ?? []) {
    const syns = synonymsFor(key);
    if (syns.length) conds.push(amenityMatch(syns));
  }

  if (filters.status?.length) {
    const inList = inArray(listingUserMeta.status, filters.status);
    // A listing with no meta row is treated as the default status, so when
    // that status is selected we must also match the NULL (unjoined) rows.
    conds.push(
      filters.status.includes(DEFAULT_STATUS)
        ? (or(inList, isNull(listingUserMeta.status)) as SQL)
        : inList,
    );
  }

  return conds;
}

/**
 * Distinct dropdown values + numeric bounds for the filter UI. Three cheap
 * DISTINCT scans plus one aggregate; runs server-side on demand.
 */
export async function getFilterFacets(): Promise<FilterFacets> {
  const [cities, neighborhoods, propertyTypes, [bounds], [tabCounts]] = await Promise.all([
    db
      .selectDistinct({ v: listings.city })
      .from(listings)
      .where(isNotNull(listings.city))
      .orderBy(listings.city),
    db
      .selectDistinct({ v: listings.neighborhood })
      .from(listings)
      .where(isNotNull(listings.neighborhood))
      .orderBy(listings.neighborhood),
    db
      .selectDistinct({ v: listings.propertyType })
      .from(listings)
      .where(isNotNull(listings.propertyType))
      .orderBy(listings.propertyType),
    db
      .select({
        minPrice: min(listings.price),
        maxPrice: max(listings.price),
        minRooms: min(listings.rooms),
        maxRooms: max(listings.rooms),
        minSqm: min(listings.sqm),
        maxSqm: max(listings.sqm),
      })
      .from(listings),
    db
      .select({
        active: sql<number>`count(*) filter (where ${listings.removedAt} is null)`,
        removed: sql<number>`count(*) filter (where ${listings.removedAt} is not null)`,
      })
      .from(listings),
  ]);

  const num = (v: string | number | null | undefined): number | null =>
    v == null ? null : Number(v);

  return {
    cities: cities.map((r) => r.v).filter((v): v is string => v != null),
    neighborhoods: neighborhoods
      .map((r) => r.v)
      .filter((v): v is string => v != null),
    propertyTypes: propertyTypes
      .map((r) => r.v)
      .filter((v): v is string => v != null),
    priceRange: { min: num(bounds?.minPrice), max: num(bounds?.maxPrice) },
    roomsRange: { min: num(bounds?.minRooms), max: num(bounds?.maxRooms) },
    sqmRange: { min: num(bounds?.minSqm), max: num(bounds?.maxSqm) },
    // count(*) comes back as a bigint string from neon-http — coerce.
    counts: {
      active: Number(tabCounts?.active ?? 0),
      removed: Number(tabCounts?.removed ?? 0),
    },
  };
}

// Re-exported so the listings query can reuse the AND-combinator consistently.
export { and };
