import { and, desc, gte, lte, type SQL } from "drizzle-orm";

import { db } from "@/db/client";
import { dailySummaries } from "@/db/schema";
import type {
  DailySummary,
  DailySummaryRecord,
  SummaryListing,
} from "@/lib/types";

function parseSummaryListings(raw: unknown): SummaryListing[] {
  const arr = typeof raw === "string" ? safeJson(raw) : raw;
  if (!Array.isArray(arr)) return [];
  return arr.filter(
    (x): x is SummaryListing => !!x && typeof x === "object",
  );
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

function toSummary(row: DailySummaryRecord): DailySummary {
  const { topListings: _t, priceDrops: _d, ...rest } = row;
  return {
    ...rest,
    topListings: parseSummaryListings(row.topListings),
    priceDrops: parseSummaryListings(row.priceDrops),
  };
}

/** Most recent daily summary, or null if none exist yet. */
export async function getLatestSummary(): Promise<DailySummary | null> {
  const rows = await db
    .select()
    .from(dailySummaries)
    .orderBy(desc(dailySummaries.summaryDate))
    .limit(1);
  return rows[0] ? toSummary(rows[0]) : null;
}

/**
 * Daily summaries, newest first. Optionally bounded by an inclusive
 * `[from, to]` date range (YYYY-MM-DD) and/or capped by `limit`.
 */
export async function getSummaries(opts: {
  from?: string;
  to?: string;
  limit?: number;
} = {}): Promise<DailySummary[]> {
  const conds: SQL[] = [];
  if (opts.from) conds.push(gte(dailySummaries.summaryDate, opts.from));
  if (opts.to) conds.push(lte(dailySummaries.summaryDate, opts.to));

  const base = db
    .select()
    .from(dailySummaries)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(dailySummaries.summaryDate));

  const rows = await (opts.limit ? base.limit(opts.limit) : base);
  return rows.map(toSummary);
}
