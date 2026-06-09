"use client";

import { useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";

import { Drawer } from "@/components/ui/drawer";
import { ListingDetail } from "@/components/listing-detail/listing-detail";
import { ListingSkeleton } from "@/components/listing-detail/listing-skeleton";
import { HE } from "@/locales/he";
import type { Listing } from "@/lib/types";

export const ListingDrawer = () => {
  const searchParams = useSearchParams();
  const modalId = searchParams.get("modal");
  if (!modalId) return null;
  return <DrawerContent id={modalId} />;
}

const DrawerContent = ({ id }: { id: string }) => {
  const router = useRouter();

  // Always close via replace so useSearchParams() updates synchronously.
  // router.back() changes the browser URL but doesn't reliably trigger a
  // React re-render of useSearchParams() in the same tick.
  // Browser back still works — it removes ?modal from history naturally.
  const close = useCallback(() => {
    const sp = new URLSearchParams(window.location.search);
    sp.delete("modal");
    const qs = sp.toString();
    router.replace(`/listings${qs ? `?${qs}` : ""}`, { scroll: false });
  }, [router]);

  const { data: listing, isPending, isError } = useQuery<Listing>({
    queryKey: ["listing", id],
    queryFn: async () => {
      const [res] = await Promise.all([
        fetch(`/api/listings/${encodeURIComponent(id)}`),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
      if (!res.ok) throw new Error(`${res.status}`);
      return res.json();
    },
  });

  return (
    <Drawer onClose={close}>
      {isPending ? (
        <ListingSkeleton />
      ) : isError ? (
        <div className="flex h-40 items-center justify-center text-sm text-red-500">
          {HE.table.loadError}
        </div>
      ) : (
        <ListingDetail listing={listing} />
      )}
    </Drawer>
  );
}
