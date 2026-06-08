import Link from "next/link";
import { notFound } from "next/navigation";

import { ListingDetail } from "@/components/listing-detail/listing-detail";
import { getListingByListingId } from "@/db/queries/listings";
import { HE } from "@/locales/he";

export const dynamic = "force-dynamic";

export default async function ListingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const listing = await getListingByListingId(decodeURIComponent(id));
  if (!listing) notFound();

  return (
    <div className="mx-auto max-w-2xl">
      <Link
        href="/listings"
        className="mb-4 inline-block text-sm text-zinc-500 hover:text-zinc-900"
      >
        {HE.nav.backToListings}
      </Link>
      <div className="rounded-lg border border-zinc-200 bg-white p-6 shadow-sm">
        <ListingDetail listing={listing} />
      </div>
    </div>
  );
}
