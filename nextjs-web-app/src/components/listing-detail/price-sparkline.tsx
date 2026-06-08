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
      <p className="text-sm text-zinc-500">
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
  const color = down ? "#059669" : lastPrice > first ? "#dc2626" : "#52525b";

  return (
    <div className="h-32 w-full" dir="ltr">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 8, bottom: 8, left: 8 }}>
          <XAxis dataKey="date" tick={{ fontSize: 11 }} minTickGap={24} />
          <YAxis
            width={56}
            tick={{ fontSize: 11 }}
            domain={["dataMin", "dataMax"]}
            tickFormatter={(v) => formatPrice(v as number)}
          />
          <Tooltip
            formatter={(v) => [formatPrice(v as number), "מחיר"]}
            labelStyle={{ direction: "rtl" }}
          />
          <Line
            type="monotone"
            dataKey="price"
            stroke={color}
            strokeWidth={2}
            dot={{ r: 3 }}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
