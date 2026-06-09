"use client";

import {
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { formatPrice } from "@/lib/format";
import type { PriceSnapshot } from "@/lib/types";

export function PriceSparkline({ history }: { history: PriceSnapshot[] }) {
  const data = history.filter((h) => h.price != null);

  if (data.length < 2) {
    return (
      <p className="text-sm text-muted">
        {data.length === 1
          ? `מחיר יחיד שנרשם: ${formatPrice(data[0].price)}`
          : "אין היסטוריית מחירים"}
      </p>
    );
  }

  const prices = data.map((d) => d.price as number);
  const first = prices[0];
  const lastPrice = prices[prices.length - 1];
  const down = lastPrice < first;
  const color = down ? "#22c55e" : lastPrice > first ? "#ef4444" : "#7f92ab";

  return (
    <div className="h-32 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
          <XAxis
            dataKey="date"
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            minTickGap={24}
            axisLine={{ stroke: "#1e2d40" }}
            tickLine={{ stroke: "#1e2d40" }}
          />
          <YAxis
            width={56}
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            domain={["dataMin", "dataMax"]}
            tickFormatter={(v) => formatPrice(v as number)}
            axisLine={{ stroke: "#1e2d40" }}
            tickLine={{ stroke: "#1e2d40" }}
          />
          <Tooltip
            formatter={(v) => [formatPrice(v as number), "מחיר"]}
            labelStyle={{ direction: "rtl", color: "#7f92ab" }}
            contentStyle={{
              background: "#0f1623",
              border: "1px solid #1e2d40",
              borderRadius: "6px",
              color: "#e2e8f0",
              fontSize: 12,
            }}
          />
          <Line
            type="monotone"
            dataKey="price"
            stroke={color}
            strokeWidth={2}
            dot={{ r: 3, fill: color }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
