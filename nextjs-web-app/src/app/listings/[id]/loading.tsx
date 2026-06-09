import { ListingSkeleton } from "@/components/listing-detail/listing-skeleton";

export default function Loading() {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="rounded-lg border border-border bg-surface p-6 shadow-sm">
        <ListingSkeleton />
      </div>
    </div>
  );
}
