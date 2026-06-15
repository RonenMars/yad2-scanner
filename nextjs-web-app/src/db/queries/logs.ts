import { sql } from "drizzle-orm";
import { db } from "@/db/client";

export type AppLogRow = {
  id: number;
  ts: string;
  run_id: string | null;
  level: string;
  logger: string;
  message: string;
  payload: Record<string, unknown>;
};

export type AuditLogRow = {
  id: number;
  ts: string;
  event_type: string;
  actor: string;
  listing_id: string | null;
  payload: Record<string, unknown>;
};

export type LogsQuery = {
  table: "app" | "audit";
  level?: string;
  run_id?: string;
  logger?: string;
  event_type?: string;
  listing_id?: string;
  since?: string;
  limit?: number;
};

export async function getAppLogs(q: Omit<LogsQuery, "table">): Promise<AppLogRow[]> {
  const limit = Math.min(q.limit ?? 100, 500);

  // Build conditions as an array and join — drizzle's sql tag handles parameterisation
  const conds: ReturnType<typeof sql>[] = [];
  if (q.level) conds.push(sql`level = ${q.level.toUpperCase()}`);
  if (q.run_id) conds.push(sql`run_id = ${q.run_id}`);
  if (q.logger) conds.push(sql`logger LIKE ${q.logger + "%"}`);
  if (q.since) conds.push(sql`ts >= ${q.since}`);

  const where =
    conds.length === 0
      ? sql``
      : sql`WHERE ${conds.reduce((acc, c) => sql`${acc} AND ${c}`)}`;

  const rows = await db.execute(
    sql`SELECT id, ts, run_id, level, logger, message, payload
        FROM app_log
        ${where}
        ORDER BY ts DESC
        LIMIT ${limit}`
  );
  return rows.rows as AppLogRow[];
}

export async function getAuditLogs(q: Omit<LogsQuery, "table">): Promise<AuditLogRow[]> {
  const limit = Math.min(q.limit ?? 100, 500);

  const conds: ReturnType<typeof sql>[] = [];
  if (q.event_type) conds.push(sql`event_type = ${q.event_type}`);
  if (q.listing_id) conds.push(sql`listing_id = ${q.listing_id}`);
  if (q.since) conds.push(sql`ts >= ${q.since}`);

  const where =
    conds.length === 0
      ? sql``
      : sql`WHERE ${conds.reduce((acc, c) => sql`${acc} AND ${c}`)}`;

  const rows = await db.execute(
    sql`SELECT id, ts, event_type, actor, listing_id, payload
        FROM audit_log
        ${where}
        ORDER BY ts DESC
        LIMIT ${limit}`
  );
  return rows.rows as AuditLogRow[];
}
