import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { formatCurrency } from "@/lib/formatters";
import type { MonthlyOrderPoint } from "@/hooks/useCompanyOverviewExtras";

export function CompanyOrdersTrend({ chartData }: { chartData: MonthlyOrderPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={chartData}>
        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
        <XAxis dataKey="month" className="text-xs" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
        <YAxis yAxisId="left" className="text-xs" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
        <YAxis yAxisId="right" orientation="right" className="text-xs" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 11 }} />
        <Tooltip
          contentStyle={{ backgroundColor: "hsl(var(--card))", border: "1px solid hsl(var(--border))", borderRadius: "8px", fontSize: "12px" }}
          formatter={(value: number, name: string) => [
            name === "value" ? formatCurrency(value) : value,
            name === "value" ? "Valore" : "Ordini",
          ]}
        />
        <Area yAxisId="left" type="monotone" dataKey="count" stroke="hsl(var(--primary))" fill="hsl(var(--primary))" fillOpacity={0.1} strokeWidth={2} name="count" />
        <Area yAxisId="right" type="monotone" dataKey="value" stroke="hsl(24 95% 45%)" fill="none" strokeWidth={2} strokeDasharray="5 5" name="value" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
