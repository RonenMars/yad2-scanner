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

export const PriceSparkline = ({ history }: { history: PriceSnapshot[] }) => {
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
      <ResponsiveContainer height="100%" width="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
          <XAxis
            axisLine={{ stroke: "#1e2d40" }}
            dataKey="date"
            minTickGap={24}
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            tickLine={{ stroke: "#1e2d40" }}
          />
          <YAxis
            axisLine={{ stroke: "#1e2d40" }}
            domain={["dataMin", "dataMax"]}
            tick={{ fontSize: 11, fill: "#7f92ab" }}
            tickFormatter={(v) => formatPrice(v as number)}
            tickLine={{ stroke: "#1e2d40" }}
            width={56}
          />
          <Tooltip
            contentStyle={{
              background: "#0f1623",
              border: "1px solid #1e2d40",
              borderRadius: "6px",
              color: "#e2e8f0",
              fontSize: 12,
            }}
            formatter={(v) => [formatPrice(v as number), "מחיר"]}
            labelStyle={{ direction: "rtl", color: "#7f92ab" }}
          />
          <Line
            dataKey="price"
            dot={{ r: 3, fill: color }}
            stroke={color}
            strokeWidth={2}
            type="monotone"
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
