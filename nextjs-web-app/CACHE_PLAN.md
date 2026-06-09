# Cache Layer Plan

## Context

The Next.js app queries Neon PostgreSQL on every request with `force-dynamic` (no caching anywhere). The Python scraper writes to the DB every ~3 hours, so listing data is stable for long windows. Adding a two-layer cache eliminates redundant DB round-trips and reduces unnecessary network fetches from the browser.

---

## Layer 1 — DB Query Cache (Next.js → Neon)

**Tool:** `unstable_cache` from `next/cache` — no new infrastructure, works natively with tags + TTL.

**Wrap these functions** by adding a cached variant export alongside each original:

| File | Original fn | Cached export | Tags | TTL |
|------|-------------|---------------|------|-----|
| `src/db/queries/listings.ts` | `getListings` | `getCachedListings` | `["listings"]` | 10800s |
| `src/db/queries/listings.ts` | `getListingByListingId` | `getCachedListingByListingId` | `["listings"]` | 10800s |
| `src/db/queries/filters.ts` | `getFilterFacets` | `getCachedFilterFacets` | `["listings"]` | 10800s |
| `src/db/queries/summaries.ts` | `getLatestSummary` | `getCachedLatestSummary` | `["summaries"]` | 10800s |
| `src/db/queries/summaries.ts` | `getSummaries` | `getCachedSummaries` | `["summaries"]` | 10800s |

TTL of 10800s (3 hours) matches the scraper interval — worst case is one full cycle of stale data.

**Pattern** (same for all five):
```ts
import { unstable_cache } from "next/cache";

export const getCachedListings = unstable_cache(
  (query: ListingsQuery) => getListings(query),
  ["listings"],           // namespace prefix — Next.js also hashes the args
  { tags: ["listings"], revalidate: 10800 }
);
```
Next.js automatically serializes the function arguments into the cache key, so each unique `{filters, sort, cursor}` combination gets its own entry. No manual `JSON.stringify` needed.

**Cache invalidation in Server Actions** (`src/app/actions/listing-meta.ts`):

Replace the three `revalidatePath("/listings")` calls with:
```ts
import { revalidatePath, revalidateTag } from "next/cache";

revalidateTag("listings");      // evicts all unstable_cache entries tagged "listings"
revalidatePath("/listings");    // also bust the RSC page render cache
```
This covers `saveListingMeta`, `addComment`, and `removeComment`. After a mutation the next read goes straight to Neon and repopulates the cache.

---

## Layer 2 — HTTP Response Cache (Next.js API → Browser)

**Remove `force-dynamic`** from all five files that declare it:
- `src/app/api/listings/route.ts`
- `src/app/api/listings/[id]/route.ts`
- `src/app/listings/page.tsx`
- `src/app/listings/[id]/page.tsx`
- `src/app/dashboard/page.tsx`

With `force-dynamic` gone and queries wrapped in `unstable_cache`, Next.js will cache RSC page renders and API responses can carry proper `Cache-Control` headers.

**Add `Cache-Control` headers** to the two API route responses:
```ts
return Response.json(page, {
  headers: { "Cache-Control": "private, max-age=30, stale-while-revalidate=60" },
});
```
- `private` — behind Basic Auth, not CDN-cacheable
- `max-age=30` — aligns with React Query's existing `staleTime: 30_000ms`; browser won't even issue a network request during this window
- `stale-while-revalidate=60` — serves stale immediately while refreshing in the background

**React Query config** (`src/components/providers.tsx`) — no change needed. `staleTime: 30s` already matches `max-age=30`.

---

## Call sites to update

Each page/route that currently calls the original query function must switch to the cached variant:

| Caller | Change |
|--------|--------|
| `src/app/api/listings/route.ts` | `getListings` → `getCachedListings` + add header |
| `src/app/api/listings/[id]/route.ts` | `getListingByListingId` → `getCachedListingByListingId` + add header |
| `src/app/listings/page.tsx` | `getListings` + `getFilterFacets` → cached variants |
| `src/app/listings/[id]/page.tsx` | `getListingByListingId` → `getCachedListingByListingId` |
| `src/app/dashboard/page.tsx` | `getLatestSummary` + `getSummaries` → cached variants |

---

## Verification

1. Run `npm run dev`, open `/listings` — confirm page loads.
2. Check server logs: first load should show Neon query; refresh within 30s should show cache hit (no DB query).
3. Change a listing's status in the UI → drawer closes → listings re-render with the new status immediately (cache busted by `revalidateTag`).
4. Open Network tab: API responses should carry `Cache-Control: private, max-age=30, stale-while-revalidate=60`.
5. Navigate away and back within 30s — React Query should serve from memory without a network request.
