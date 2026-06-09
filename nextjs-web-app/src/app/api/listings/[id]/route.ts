import { NextResponse } from "next/server";

import { getListingByListingId } from "@/db/queries/listings";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const listing = await getListingByListingId(decodeURIComponent(id));
  if (!listing)
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json(listing);
}
