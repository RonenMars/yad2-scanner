import { getListings } from "@/db/queries/listings";
import { parseListingsQuery } from "@/lib/listing-params";

// Reads must always reflect live scraper data — never cache this handler.
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const page = await getListings(parseListingsQuery(searchParams));
  return Response.json(page);
}
