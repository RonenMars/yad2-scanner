"use client";

import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatPrice } from "@/lib/format";
import { HE } from "@/locales/he";

export interface TrendPoint {
  date: string;
  avgPrice: number | null;
  minPrice: number | null;
  maxPrice: number | null;
}

export function TrendChart({ data }: { data: TrendPoint[] }) {
  if (data.length < 2) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-zinc-700">
        {HE.chart.notEnoughData}
      </div>
    );
  }

  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 12, bottom: 4, left: 12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f1f1" />
          <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={24} />
          <YAxis
            width={64}
            tick={{ fontSize: 11 }}
            tickFormatter={(v) => formatPrice(v as number)}
            domain={["auto", "auto"]}
          />
          <Tooltip formatter={(v, n) => [formatPrice(v as number), label(n)]} />
          <Line
            type="monotone"
            dataKey="avgPrice"
            name="avg"
            stroke="#2563eb"
            strokeWidth={2}
            dot={{ r: 3 }}
          />
          <Line
            type="monotone"
            dataKey="minPrice"
            name="min"
            stroke="#059669"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="maxPrice"
            name="max"
            stroke="#dc2626"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function label(name: unknown): string {
  if (name === "avg") return HE.chart.avg;
  if (name === "min") return HE.chart.min;
  if (name === "max") return HE.chart.max;
  return String(name);
}
