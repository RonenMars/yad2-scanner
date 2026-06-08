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
      <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-zinc-500">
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
        <h1 className="text-lg font-semibold text-zinc-900">{HE.nav.dashboard}</h1>
        <span className="text-sm text-zinc-500">{latest.summaryDate}</span>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard label={HE.dashboard.newToday} value={formatNumber(latest.newCount)} />
        <KpiCard label={HE.dashboard.avgPrice} value={formatPrice(latest.avgPrice)} />
        <KpiCard label={HE.dashboard.minPrice} value={formatPrice(latest.minPrice)} />
        <KpiCard label={HE.dashboard.maxPrice} value={formatPrice(latest.maxPrice)} />
        <KpiCard
          label={HE.dashboard.trendVs7d}
          value={t == null ? "—" : formatPercent(t)}
          tone={trendTone}
          sub={t == null ? HE.dashboard.notEnoughData : undefined}
        />
      </div>

      <section className="rounded-lg border border-zinc-200 bg-white p-4 shadow-sm">
        <h2 className="mb-2 text-sm font-semibold text-zinc-700">
          {HE.dashboard.pricesTrend}
        </h2>
        <TrendChart data={trend} />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <SummaryList
          title={HE.dashboard.cheapest}
          items={latest.topListings}
          empty={HE.dashboard.noListings}
        />
        <SummaryList
          title={HE.dashboard.priceDrops}
          items={latest.priceDrops}
          empty={HE.dashboard.noPriceDrops}
          showDelta
        />
      </div>
    </div>
  );
}
