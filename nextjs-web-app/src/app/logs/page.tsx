import { getAppLogs } from "@/db/queries/logs";
import { LogsExplorer } from "@/components/log-viewer/logs-explorer";

export const dynamic = "force-dynamic";

type SearchParams = Record<string, string | string[] | undefined>;

function first(v: string | string[] | undefined): string {
  return Array.isArray(v) ? (v[0] ?? "") : (v ?? "");
}

export default async function LogsPage({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;

  const table = first(sp.table) === "audit" ? "audit" : "app";
  const limit = Math.min(parseInt(first(sp.limit) || "100", 10) || 100, 500);

  const initialRows = table === "app"
    ? await getAppLogs({
        level: first(sp.level) || undefined,
        run_id: first(sp.run_id) || undefined,
        logger: first(sp.logger) || undefined,
        since: first(sp.since) || undefined,
        limit,
      })
    : [];

  const initialFilters = {
    table: table as "app" | "audit",
    level: first(sp.level),
    run_id: first(sp.run_id),
    logger: first(sp.logger),
    event_type: first(sp.event_type),
    listing_id: first(sp.listing_id),
    since: first(sp.since),
    limit: String(limit),
  };

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-lg font-semibold text-foreground">Logs</h1>
        <p className="text-sm text-muted">
          app_log · audit_log — live from Neon
        </p>
      </header>
      <LogsExplorer initialRows={initialRows} initialFilters={initialFilters} />
    </div>
  );
}
