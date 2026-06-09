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

export const TrendChart = ({ data }: { data: TrendPoint[] }) => {
  if (data.length < 2) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-muted">
        {HE.chart.notEnoughData}
      </div>
    );
  }

  return (
    <div className="h-64 w-full" dir="ltr">
      <ResponsiveContainer height="100%" width="100%">
        <LineChart data={data} margin={{ top: 10, right: 12, bottom: 4, left: 12 }}>
          <CartesianGrid stroke="#1e2d40" strokeDasharray="3 3" />
          <XAxis
            axisLine={{ stroke: "#1e2d40" }}
            dataKey="date"
            minTickGap={24}
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            tickLine={{ stroke: "#1e2d40" }}
          />
          <YAxis
            axisLine={{ stroke: "#1e2d40" }}
            domain={["auto", "auto"]}
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            tickFormatter={(v) => formatPrice(v as number)}
            tickLine={{ stroke: "#1e2d40" }}
            width={64}
          />
          <Tooltip
            contentStyle={{
              background: "#0f1623",
              border: "1px solid #1e2d40",
              borderRadius: "6px",
              color: "#e2e8f0",
              fontSize: 12,
            }}
            formatter={(v, n) => [formatPrice(v as number), label(n)]}
            labelStyle={{ color: "#7f92ab" }}
          />
          <Line
            dataKey="avgPrice"
            dot={{ r: 3, fill: "#3b82f6" }}
            name="avg"
            stroke="#3b82f6"
            strokeWidth={2}
            type="monotone"
          />
          <Line
            dataKey="minPrice"
            dot={false}
            name="min"
            stroke="#22c55e"
            strokeDasharray="4 3"
            strokeWidth={1.5}
            type="monotone"
          />
          <Line
            dataKey="maxPrice"
            dot={false}
            name="max"
            stroke="#ef4444"
            strokeDasharray="4 3"
            strokeWidth={1.5}
            type="monotone"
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
