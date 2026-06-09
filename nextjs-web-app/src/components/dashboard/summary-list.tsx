import Link from "next/link";

import { formatPrice } from "@/lib/format";
import { HE } from "@/locales/he";
import type { SummaryListing } from "@/lib/types";

export function SummaryList({
  title,
  items,
  empty,
  showDelta = false,
}: {
  title: string;
  items: SummaryListing[];
  empty: string;
  showDelta?: boolean;
}) {
  return (
    <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
      <h2 className="mb-3 text-sm font-semibold text-muted">{title}</h2>
      {items.length === 0 ? (
        <p className="text-sm text-faint">{empty}</p>
      ) : (
        <ul className="divide-y divide-border">
          {items.map((it, i) => (
            <li
              key={`${it.listingId ?? i}`}
              className="flex items-center justify-between gap-3 py-2"
            >
              <div className="min-w-0">
                <div className="truncate text-sm text-foreground">
                  {it.neighborhood ?? "—"}
                </div>
                {it.listingUrl && (
                  <a
                    href={it.listingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs text-faint hover:text-muted transition-colors"
                  >
                    {HE.detail.viewOnYad2}
                  </a>
                )}
              </div>
              <div className="flex items-center gap-2 whitespace-nowrap">
                {showDelta && it.delta != null && (
                  <span className="text-xs font-medium text-success tabular-nums">
                    {formatPrice(it.delta)}
                  </span>
                )}
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {formatPrice(it.price)}
                </span>
                {it.listingId && (
                  <Link
                    href={`/listings/${encodeURIComponent(it.listingId)}`}
                    className="text-xs text-accent hover:underline"
                  >
                    {HE.detail.details}
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
