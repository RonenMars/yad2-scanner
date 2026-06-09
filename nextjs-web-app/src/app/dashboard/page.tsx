import { KpiCard } from "@/components/dashboard/kpi-card";
import { SummaryList } from "@/components/dashboard/summary-list";
import { TrendChart, type TrendPoint } from "@/components/dashboard/trend-chart";
import { getLatestSummary, getSummaries } from "@/db/queries/summaries";
import { formatNumber, formatPercent, formatPrice } from "@/lib/format";
import { HE } from "@/locales/he";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const [latest, summaries] = await Promise.all([
    getLatestSummary(),
    getSummaries({ limit: 30 }),
  ]);

  if (!latest) {
    return (
      <div className="rounded-lg border border-border bg-surface p-8 text-center text-muted">
        {HE.dashboard.noData}
      </div>
    );
  }

  // Summaries come newest-first; chart wants chronological order.
  const trend: TrendPoint[] = [...summaries].reverse().map((s) => ({
    date: s.summaryDate ?? "",
    avgPrice: s.avgPrice,
    minPrice: s.minPrice,
    maxPrice: s.maxPrice,
  }));

  const t = latest.priceTrendVs7D;
  const trendTone = t == null ? "default" : t > 0 ? "up" : t < 0 ? "down" : "default";

  return (
    <div className="space-y-6">
      <header className="flex items-baseline justify-between">
        <h1 className="text-lg font-semibold text-foreground">{HE.nav.dashboard}</h1>
        <span className="text-sm text-muted">{latest.summaryDate}</span>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard label={HE.dashboard.newToday} value={formatNumber(latest.newCount)} />
        <KpiCard label={HE.dashboard.avgPrice} value={formatPrice(latest.avgPrice)} />
        <KpiCard label={HE.dashboard.minPrice} value={formatPrice(latest.minPrice)} />
        <KpiCard label={HE.dashboard.maxPrice} value={formatPrice(latest.maxPrice)} />
        <KpiCard
          label={HE.dashboard.trendVs7d}
          sub={t == null ? HE.dashboard.notEnoughData : undefined}
          tone={trendTone}
          value={t == null ? "—" : formatPercent(t)}
        />
      </div>

      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <h2 className="mb-2 text-sm font-semibold text-muted">
          {HE.dashboard.pricesTrend}
        </h2>
        <TrendChart data={trend} />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <SummaryList
          empty={HE.dashboard.noListings}
          items={latest.topListings}
          title={HE.dashboard.cheapest}
        />
        <SummaryList
          empty={HE.dashboard.noPriceDrops}
          items={latest.priceDrops}
          showDelta
          title={HE.dashboard.priceDrops}
        />
      </div>
    </div>
  );
}
