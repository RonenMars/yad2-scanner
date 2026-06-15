import { getAppLogs, getAuditLogs } from "@/db/queries/logs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;

  const table = sp.get("table") === "audit" ? "audit" : "app";
  const limit = Math.min(parseInt(sp.get("limit") ?? "100", 10) || 100, 500);
  const since = sp.get("since") ?? undefined;

  if (table === "audit") {
    const rows = await getAuditLogs({
      event_type: sp.get("event_type") ?? undefined,
      listing_id: sp.get("listing_id") ?? undefined,
      since,
      limit,
    });
    return Response.json({ table, rows });
  }

  const rows = await getAppLogs({
    level: sp.get("level") ?? undefined,
    run_id: sp.get("run_id") ?? undefined,
    logger: sp.get("logger") ?? undefined,
    since,
    limit,
  });
  return Response.json({ table, rows });
}
