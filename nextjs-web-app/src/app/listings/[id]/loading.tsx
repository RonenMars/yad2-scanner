import { ListingSkeleton } from "@/components/listing-detail/listing-skeleton";

export default function Loading() {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="rounded-lg border border-zinc-800 bg-white p-6 shadow-sm">
        <ListingSkeleton />
      </div>
    </div>
  );
}
