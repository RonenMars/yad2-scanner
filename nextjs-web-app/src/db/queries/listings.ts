import {
  and,
  asc,
  desc,
  eq,
  gt,
  isNull,
  lt,
  or,
  sql,
  type Column,
  type SQL,
} from "drizzle-orm";

import { db } from "@/db/client";
import { listings } from "@/db/schema";
import { listingUserMeta } from "@/db/schema.app";
import { buildFilterConditions } from "@/db/queries/filters";
import { featureFlags, hasFeature, MAMAD_SYNONYMS } from "@/lib/features";
import { toListingStatus } from "@/lib/listing-status";
import type {
  Listing,
  ListingComment,
  ListingRecord,
  ListingUserMetaRecord,
  ListingsPage,
  ListingsQuery,
  Notification,
  PriceSnapshot,
  SortField,
} from "@/lib/types";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const SORT_COLUMNS: Record<SortField, Column> = {
  price: listings.price,
  rooms: listings.rooms,
  sqm: listings.sqm,
  dateFound: listings.dateFound,
  lastSeen: listings.lastSeen,
};

/** Value of the active sort column for a row — the keyset cursor's `v`. */
type CursorValue = string | number | null;

function sortValueOf(row: ListingRecord, field: SortField): CursorValue {
  return row[field as keyof ListingRecord] as CursorValue;
}

// --- JSONB coercion (neon-http already parses JSON; tolerate strings too) ---

function parseFeatures(raw: unknown): string[] {
  const arr = typeof raw === "string" ? safeJson(raw) : raw;
  return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
}

function parsePriceHistory(raw: unknown): PriceSnapshot[] {
  const arr = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((x): x is PriceSnapshot => !!x && typeof x === "object" && "date" in x)
    .slice()
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** A joined row: the listing plus its (nullable) web-owned tracking meta. */
type JoinedRow = {
  listings: ListingRecord;
  listing_user_meta: ListingUserMetaRecord | null;
};

/**
 * The comment thread for a meta row. Falls back to wrapping the legacy single
 * `comment` column when the new `comments` array is empty, so rows written
 * before the migration still surface their note.
 */
function hydrateComments(m: ListingUserMetaRecord | null): ListingComment[] {
  const comments = (m?.comments as ListingComment[] | undefined) ?? [];
  if (comments.length > 0) return comments;
  if (m?.comment) {
    return [{ id: "legacy", body: m.comment, createdAt: m.updatedAt ?? "" }];
  }
  return [];
}

function hydrateNotifications(m: ListingUserMetaRecord | null): Notification[] {
  return (m?.notifications as Notification[] | undefined) ?? [];
}

function parseImages(raw: unknown): string[] {
  const arr = typeof raw === "string" ? safeJson(raw) : raw;
  return Array.isArray(arr) ? arr.filter((x): x is string => typeof x === "string") : [];
}

function toListing(row: JoinedRow): Listing {
  const { listings: l, listing_user_meta: m } = row;
  const features = parseFeatures(l.features);
  const { features: _f, priceHistory: _p, images: _i, ...rest } = l;
  return {
    ...rest,
    features,
    priceHistory: parsePriceHistory(l.priceHistory),
    images: parseImages(l.images),
    amenities: featureFlags(features),
    hasMamad: hasFeature(features, MAMAD_SYNONYMS),
    // Web-owned tracking meta (absent row → defaults).
    status: toListingStatus(m?.status),
    comments: hydrateComments(m),
    notifications: hydrateNotifications(m),
    followUpAt: m?.followUpAt ?? null,
    metaUpdatedAt: m?.updatedAt ?? null,
  };
}

// --- Keyset cursor (opaque base64url of [sortValue, id]) ---

function encodeCursor(v: CursorValue, id: number): string {
  return Buffer.from(JSON.stringify([v, id])).toString("base64url");
}

function decodeCursor(cursor: string): { v: CursorValue; id: number } | null {
  try {
    const [v, id] = JSON.parse(Buffer.from(cursor, "base64url").toString());
    if (typeof id !== "number") return null;
    return { v, id };
  } catch {
    return null;
  }
}

/**
 * Predicate selecting rows strictly after the cursor, consistent with an
 * ORDER BY `(col <dir> NULLS LAST, id <dir>)`. NULLs sort last in both
 * directions, and `id` (the non-null PK) is the stable tiebreaker.
 */
function afterCursor(
  col: Column,
  dir: "asc" | "desc",
  v: CursorValue,
  id: number,
): SQL {
  if (v === null) {
    // Already in the trailing NULL region — only later NULL rows remain.
    return dir === "asc"
      ? (and(isNull(col), gt(listings.id, id)) as SQL)
      : (and(isNull(col), lt(listings.id, id)) as SQL);
  }
  const beyond = dir === "asc" ? gt(col, v) : lt(col, v);
  const tie =
    dir === "asc" ? gt(listings.id, id) : lt(listings.id, id);
  // ...non-null rows past the cursor, the id-tiebreak, then all NULL rows.
  return or(beyond, and(eq(col, v), tie), isNull(col)) as SQL;
}

/**
 * Filterable, sortable, keyset-paginated listings query. Fetches one extra row
 * to determine whether a next page exists. Returns parsed `Listing`s.
 */
export async function getListings(
  query: ListingsQuery = {},
): Promise<ListingsPage> {
  const field: SortField = query.sort?.field ?? "dateFound";
  const dir = query.sort?.dir ?? "desc";
  const limit = Math.min(Math.max(query.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const col = SORT_COLUMNS[field];

  const conds = buildFilterConditions(query.filters ?? {});
  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (decoded) conds.push(afterCursor(col, dir, decoded.v, decoded.id));
  }
  const where = conds.length ? and(...conds) : undefined;

  const nullsLast = dir === "asc" ? sql`${col} asc nulls last` : sql`${col} desc nulls last`;
  const tiebreak = dir === "asc" ? asc(listings.id) : desc(listings.id);

  const rows = await db
    .select()
    .from(listings)
    .leftJoin(
      listingUserMeta,
      eq(listings.listingId, listingUserMeta.listingId),
    )
    .where(where)
    .orderBy(nullsLast, tiebreak)
    .limit(limit + 1);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const last = page.at(-1);
  const nextCursor =
    hasMore && last
      ? encodeCursor(sortValueOf(last.listings, field), last.listings.id)
      : null;

  return { items: page.map(toListing), nextCursor };
}

/** Single listing by its Yad2 `listing_id` (the stable URL key). */
export async function getListingByListingId(
  listingId: string,
): Promise<Listing | null> {
  const rows = await db
    .select()
    .from(listings)
    .leftJoin(
      listingUserMeta,
      eq(listings.listingId, listingUserMeta.listingId),
    )
    .where(eq(listings.listingId, listingId))
    .limit(1);
  return rows[0] ? toListing(rows[0]) : null;
}
