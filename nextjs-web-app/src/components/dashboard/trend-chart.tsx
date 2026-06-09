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
      <div className="flex h-64 items-center justify-center text-sm text-muted">
        {HE.chart.notEnoughData}
      </div>
    );
  }

  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 12, bottom: 4, left: 12 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#1e2d40" />
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            minTickGap={24}
            axisLine={{ stroke: "#1e2d40" }}
            tickLine={{ stroke: "#1e2d40" }}
          />
          <YAxis
            width={64}
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            tickFormatter={(v) => formatPrice(v as number)}
            domain={["auto", "auto"]}
            axisLine={{ stroke: "#1e2d40" }}
            tickLine={{ stroke: "#1e2d40" }}
          />
          <Tooltip
            formatter={(v, n) => [formatPrice(v as number), label(n)]}
            contentStyle={{
              background: "#0f1623",
              border: "1px solid #1e2d40",
              borderRadius: "6px",
              color: "#e2e8f0",
              fontSize: 12,
            }}
            labelStyle={{ color: "#7f92ab" }}
          />
          <Line
            type="monotone"
            dataKey="avgPrice"
            name="avg"
            stroke="#3b82f6"
            strokeWidth={2}
            dot={{ r: 3, fill: "#3b82f6" }}
          />
          <Line
            type="monotone"
            dataKey="minPrice"
            name="min"
            stroke="#22c55e"
            strokeWidth={1.5}
            strokeDasharray="4 3"
            dot={false}
          />
          <Line
            type="monotone"
            dataKey="maxPrice"
            name="max"
            stroke="#ef4444"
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
