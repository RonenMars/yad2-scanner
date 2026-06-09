import { getListings } from "@/db/queries/listings";
import { getFilterFacets } from "@/db/queries/filters";
import {
  buildListingParams,
  parseListingFilters,
  parseListingSort,
  parseListingsQuery,
} from "@/lib/listing-params";
import { ListingsExplorer } from "@/components/listings/listings-explorer";

type SearchParams = Record<string, string | string[] | undefined>;

function toURLSearchParams(object: SearchParams): URLSearchParams {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(object)) {
    if (Array.isArray(v)) v.forEach((x) => sp.append(k, x));
    else if (v != null) sp.set(k, v);
  }
  return sp;
}

// Listing data is live (scraper-owned); render dynamically, never cache.
export const dynamic = "force-dynamic";

export default async function ListingsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = toURLSearchParams(await searchParams);
  const filters = parseListingFilters(sp);
  const sort = parseListingSort(sp);

  const [initialPage, facets] = await Promise.all([
    getListings(parseListingsQuery(sp)),
    getFilterFacets(),
  ]);

  // Key the seeded React Query cache to the same params the client will use.
  const initialParams = buildListingParams(filters, sort).toString();

  return (
    <ListingsExplorer
      facets={facets}
      initialFilters={filters}
      initialPage={initialPage}
      initialParams={initialParams}
      initialSort={sort}
    />
  );
}
