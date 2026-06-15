"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AppLogRow, AuditLogRow } from "@/db/queries/logs";

type Table = "app" | "audit";

type Filters = {
  table: Table;
  level: string;
  run_id: string;
  logger: string;
  event_type: string;
  listing_id: string;
  since: string;
  limit: string;
};

const LEVEL_BADGE: Record<string, string> = {
  DEBUG: "text-muted",
  INFO: "text-emerald-400",
  WARNING: "text-yellow-400",
  ERROR: "text-red-400",
  CRITICAL: "text-red-500 font-bold",
};

const DEFAULT_FILTERS: Filters = {
  table: "app",
  level: "",
  run_id: "",
  logger: "",
  event_type: "",
  listing_id: "",
  since: "",
  limit: "100",
};

function buildParams(f: Filters): string {
  const sp = new URLSearchParams();
  sp.set("table", f.table);
  if (f.level) sp.set("level", f.level);
  if (f.run_id) sp.set("run_id", f.run_id);
  if (f.logger) sp.set("logger", f.logger);
  if (f.event_type) sp.set("event_type", f.event_type);
  if (f.listing_id) sp.set("listing_id", f.listing_id);
  if (f.since) sp.set("since", f.since);
  if (f.limit && f.limit !== "100") sp.set("limit", f.limit);
  return sp.toString();
}

function fmtTs(ts: string): string {
  return ts.replace("T", " ").slice(0, 19);
}

function fmtPayload(p: unknown): string {
  if (!p || (typeof p === "object" && Object.keys(p as object).length === 0)) return "";
  try {
    return JSON.stringify(p);
  } catch {
    return String(p);
  }
}

export function LogsExplorer({
  initialRows,
  initialFilters,
}: {
  initialRows: (AppLogRow | AuditLogRow)[];
  initialFilters: Filters;
}) {
  const [filters, setFilters] = useState<Filters>(initialFilters);
  const [rows, setRows] = useState<(AppLogRow | AuditLogRow)[]>(initialRows);
  const [loading, setLoading] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchLogs = useCallback(async (f: Filters) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/log-data?${buildParams(f)}`);
      const data = await res.json();
      setRows(data.rows ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  const patch = (p: Partial<Filters>) => {
    setFilters((prev) => {
      const next = { ...prev, ...p };
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => fetchLogs(next), 300);
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const isApp = filters.table === "app";

  return (
    <div className="space-y-4" dir="ltr">
      {/* Filter bar */}
      <section className="rounded-lg border border-border bg-surface p-4 shadow-sm">
        <div className="flex flex-wrap items-end gap-3">
          {/* Table toggle */}
          <div className="flex rounded-md border border-border overflow-hidden text-sm">
            {(["app", "audit"] as Table[]).map((t) => (
              <button
                key={t}
                className={`px-3 py-1.5 transition-colors ${
                  filters.table === t
                    ? "bg-accent text-accent-fg"
                    : "bg-surface text-muted hover:bg-surface-raised"
                }`}
                onClick={() => patch({ table: t })}
                type="button"
              >
                {t === "app" ? "app_log" : "audit_log"}
              </button>
            ))}
          </div>

          {isApp && (
            <>
              <Field
                label="Level"
                value={filters.level}
                onChange={(v) => patch({ level: v })}
                as="select"
                options={["", "DEBUG", "INFO", "WARNING", "ERROR"]}
              />
              <Field
                label="run_id"
                value={filters.run_id}
                onChange={(v) => patch({ run_id: v })}
                placeholder="e.g. d83bab42"
              />
              <Field
                label="logger"
                value={filters.logger}
                onChange={(v) => patch({ logger: v })}
                placeholder="e.g. yad2.scraper"
              />
            </>
          )}

          {!isApp && (
            <>
              <Field
                label="event_type"
                value={filters.event_type}
                onChange={(v) => patch({ event_type: v })}
                placeholder="e.g. listing.new"
              />
              <Field
                label="listing_id"
                value={filters.listing_id}
                onChange={(v) => patch({ listing_id: v })}
                placeholder="listing id"
              />
            </>
          )}

          <Field
            label="since"
            value={filters.since}
            onChange={(v) => patch({ since: v })}
            placeholder="YYYY-MM-DD"
          />

          <Field
            label="limit"
            value={filters.limit}
            onChange={(v) => patch({ limit: v })}
            as="select"
            options={["50", "100", "200", "500"]}
          />

          <span className="ms-auto text-xs text-muted self-end pb-1.5">
            {loading ? "Loading…" : `${rows.length} rows`}
          </span>
        </div>
      </section>

      {/* Table */}
      <div className="rounded-lg border border-border bg-surface shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs font-mono">
            <thead>
              <tr className="border-b border-border bg-surface-raised text-muted text-left">
                <th className="px-3 py-2 font-medium whitespace-nowrap">timestamp</th>
                {isApp ? (
                  <>
                    <th className="px-3 py-2 font-medium">level</th>
                    <th className="px-3 py-2 font-medium">run_id</th>
                    <th className="px-3 py-2 font-medium">logger</th>
                    <th className="px-3 py-2 font-medium w-full">message</th>
                    <th className="px-3 py-2 font-medium">payload</th>
                  </>
                ) : (
                  <>
                    <th className="px-3 py-2 font-medium">event_type</th>
                    <th className="px-3 py-2 font-medium">actor</th>
                    <th className="px-3 py-2 font-medium">listing_id</th>
                    <th className="px-3 py-2 font-medium w-full">payload</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td
                    className="px-3 py-6 text-center text-muted"
                    colSpan={isApp ? 6 : 5}
                  >
                    {loading ? "Loading…" : "No rows"}
                  </td>
                </tr>
              ) : (
                rows.map((row) =>
                  isApp ? (
                    <AppRow key={row.id} row={row as AppLogRow} />
                  ) : (
                    <AuditRow key={row.id} row={row as AuditLogRow} />
                  )
                )
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function AppRow({ row }: { row: AppLogRow }) {
  const [open, setOpen] = useState(false);
  const levelClass = LEVEL_BADGE[row.level] ?? "text-foreground";
  const payload = fmtPayload(row.payload);

  return (
    <>
      <tr
        className="border-b border-border/50 hover:bg-surface-raised/40 cursor-pointer transition-colors"
        onClick={() => payload && setOpen((o) => !o)}
      >
        <td className="px-3 py-1.5 whitespace-nowrap text-faint">
          {fmtTs(String(row.ts))}
        </td>
        <td className={`px-3 py-1.5 whitespace-nowrap font-semibold ${levelClass}`}>
          {row.level}
        </td>
        <td className="px-3 py-1.5 text-cyan-600 whitespace-nowrap">
          {row.run_id?.slice(0, 8) ?? ""}
        </td>
        <td className="px-3 py-1.5 text-purple-400 whitespace-nowrap">
          {(row.logger ?? "").replace("yad2.", "")}
        </td>
        <td className="px-3 py-1.5 text-foreground max-w-xl truncate">
          {row.message}
        </td>
        <td className="px-3 py-1.5 text-muted max-w-xs truncate">
          {payload ? (open ? "▾" : "▸") : ""}
        </td>
      </tr>
      {open && payload && (
        <tr className="bg-surface-raised/30 border-b border-border/50">
          <td className="px-3 py-2" colSpan={6}>
            <pre className="text-xs text-muted whitespace-pre-wrap break-all">
              {JSON.stringify(row.payload, null, 2)}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}

function AuditRow({ row }: { row: AuditLogRow }) {
  const [open, setOpen] = useState(false);
  const payload = fmtPayload(row.payload);

  return (
    <>
      <tr
        className="border-b border-border/50 hover:bg-surface-raised/40 cursor-pointer transition-colors"
        onClick={() => payload && setOpen((o) => !o)}
      >
        <td className="px-3 py-1.5 whitespace-nowrap text-faint">
          {fmtTs(String(row.ts))}
        </td>
        <td className="px-3 py-1.5 text-cyan-400 whitespace-nowrap">
          {row.event_type}
        </td>
        <td className="px-3 py-1.5 text-purple-400 whitespace-nowrap">
          {row.actor}
        </td>
        <td className="px-3 py-1.5 text-muted whitespace-nowrap">
          {row.listing_id ?? ""}
        </td>
        <td className="px-3 py-1.5 text-muted max-w-xl truncate">
          {payload ? (open ? "▾ " : "▸ ") : ""}{payload}
        </td>
      </tr>
      {open && payload && (
        <tr className="bg-surface-raised/30 border-b border-border/50">
          <td className="px-3 py-2" colSpan={5}>
            <pre className="text-xs text-muted whitespace-pre-wrap break-all">
              {JSON.stringify(row.payload, null, 2)}
            </pre>
          </td>
        </tr>
      )}
    </>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  as,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  as?: "select";
  options?: string[];
}) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted">
      {label}
      {as === "select" ? (
        <select
          className="min-w-28 rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          {options?.map((o) => (
            <option key={o} value={o}>
              {o || "all"}
            </option>
          ))}
        </select>
      ) : (
        <input
          className="min-w-28 rounded-md border border-border bg-surface-raised px-2 py-1.5 text-sm text-foreground placeholder:text-faint"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </label>
  );
}
