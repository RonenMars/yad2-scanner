import { getAuditLogs } from "@/db/queries/logs";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const sp = new URL(request.url).searchParams;
  const rows = await getAuditLogs({
    event_type: sp.get("event_type") ?? undefined,
    listing_id: sp.get("listing_id") ?? undefined,
    since: sp.get("since") ?? undefined,
    limit: Math.min(parseInt(sp.get("limit") ?? "50", 10) || 50, 200),
  });
  return Response.json(rows);
}
