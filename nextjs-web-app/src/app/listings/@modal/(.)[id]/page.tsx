import { notFound } from "next/navigation";

import { Drawer } from "@/components/ui/drawer";
import { ListingDetail } from "@/components/listing-detail/listing-detail";
import { getListingByListingId } from "@/db/queries/listings";

export const dynamic = "force-dynamic";

export default async function InterceptedListingModal({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const listing = await getListingByListingId(decodeURIComponent(id));
  if (!listing) notFound();

  return (
    <Drawer>
      <ListingDetail listing={listing} />
    </Drawer>
  );
}
