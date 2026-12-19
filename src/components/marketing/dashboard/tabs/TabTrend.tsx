import { memo } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { DashboardTrendChart } from "@/components/marketing/dashboard/DashboardTrendChart";
import { calcDelta, fmt, fmtCur } from "@/components/marketing/dashboard/utils";
import { tassiDashboard, tassoTestoDashboard } from "@/components/marketing/dashboard/tassiDashboard";
import { cn } from "@/lib/utils";
import type { DashboardStats } from "@/hooks/useMarketingDashboard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  data: DashboardStats | undefined;
  isLoading: boolean;
}

/*
 * Tab «Trend»: l'andamento del periodo e, sopra, i totali messi accanto al
 * periodo precedente (stessa durata, subito prima), così si vede se si sta
 * andando meglio o peggio senza fare i conti a mano.
 */
export const TabTrend = memo(function TabTrend({ data, isLoading }: Props) {
  const t = useT();
  const k = data?.kpi;
  const p = data?.kpi_prev;
  const tassi = tassiDashboard(k);
  const tassiPrima = tassiDashboard(p);
  const tasso = (v: number) => tassoTestoDashboard(v, 1);
  const voci: Array<{ label: string; ora: number | null; prima: number | null | undefined; f: (v: number) => string }> = k
    ? [
        { label: t("Lead nuovi"), ora: k.leads_new, prima: p?.leads_new, f: fmt },
        { label: t("Appuntamenti"), ora: k.appointments_set, prima: p?.appointments_set, f: fmt },
        { label: t("Vendite"), ora: k.contracts_won, prima: p?.contracts_won, f: fmt },
        { label: t("Fatturato"), ora: k.revenue, prima: p?.revenue, f: fmtCur },
        // senza appuntamenti con l'esito o opportunità chiuse il tasso non c'è: «—», non 0%
        { label: t("Show rate (esitati)"), ora: tassi.showRateEsitati, prima: p ? tassiPrima.showRateEsitati : undefined, f: tasso },
        { label: t("Vinte su chiuse"), ora: tassi.vinteSuChiuse, prima: p ? tassiPrima.vinteSuChiuse : undefined, f: tasso },
      ]
    : [];

  return (
    <div className="space-y-4">
      {voci.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {voci.map((v) => {
            const d = v.prima == null || v.ora == null ? null : calcDelta(v.ora, Number(v.prima));
            return (
              <div key={v.label} className="rounded-xl border border-border bg-card px-3 py-2">
                <div className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{v.label}</div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-lg font-bold tabular-nums text-foreground">{v.ora == null ? "—" : v.f(v.ora)}</span>
                  {d && d.direction !== "flat" && (
                    <span className={cn("inline-flex items-center text-[11px] font-semibold", d.direction === "up" ? "text-emerald-600" : "text-red-600")}>
                      {d.direction === "up" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}{d.value}%
                    </span>
                  )}
                </div>
                <div className="truncate text-[11px] text-muted-foreground">{t("prima:")} {v.prima == null ? "—" : v.f(Number(v.prima))}</div>
              </div>
            );
          })}
        </div>
      )}
      <DashboardTrendChart trend={data?.trend} isLoading={isLoading} />
    </div>
  );
});
