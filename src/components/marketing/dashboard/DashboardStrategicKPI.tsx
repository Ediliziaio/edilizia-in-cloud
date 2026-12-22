import { memo } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { TrendingUp, TrendingDown, Minus, Euro, Trophy, Target, CalendarCheck, BarChart3, Zap } from "lucide-react";
import { cn } from "@/lib/utils";
import type { KpiData, KpiPrevData } from "@/hooks/useMarketingDashboard";
import { formatValue, calcDelta } from "./utils";
import { tassiDashboard } from "./tassiDashboard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  kpi: KpiData | undefined;
  kpiPrev: KpiPrevData | undefined;
  isLoading: boolean;
}

interface StrategicCard {
  key: keyof KpiData;
  label: string;
  tooltip: string;
  icon: React.ElementType;
  format: "currency" | "number" | "percent";
  target?: number;
  accentClass: string;
  borderClass: string;
  progressClass: string;
}

const STRATEGIC_CARDS: StrategicCard[] = [
  { key: "revenue", label: "Fatturato", tooltip: "Preventivi firmati nel periodo (imponibile) più le opportunità vinte senza preventivo", icon: Euro, format: "currency", target: 50000, accentClass: "text-emerald-600 dark:text-emerald-400", borderClass: "border-l-emerald-500", progressClass: "[&>div]:bg-emerald-500" },
  { key: "contracts_won", label: "Vendite", tooltip: "Preventivi firmati più opportunità vinte senza preventivo", icon: Trophy, format: "number", target: 10, accentClass: "text-amber-600 dark:text-amber-400", borderClass: "border-l-amber-500", progressClass: "[&>div]:bg-amber-500" },
  { key: "pipeline_active_value", label: "Pipeline Attiva", tooltip: "Valore delle opportunità aperte oggi", icon: BarChart3, format: "currency", accentClass: "text-blue-600 dark:text-blue-400", borderClass: "border-l-blue-500", progressClass: "[&>div]:bg-blue-500" },
  { key: "forecast_30d", label: "Forecast 30gg", tooltip: "Stima: tasso chiusura × ticket medio × opportunità in fasi avanzate", icon: Zap, format: "currency", accentClass: "text-violet-600 dark:text-violet-400", borderClass: "border-l-violet-500", progressClass: "[&>div]:bg-violet-500" },
  { key: "close_rate", label: "Vinte su chiuse", tooltip: "Vinte ÷ (vinte + perse) × 100, solo opportunità — le scartate non contano", icon: Target, format: "percent", target: 30, accentClass: "text-rose-600 dark:text-rose-400", borderClass: "border-l-rose-500", progressClass: "[&>div]:bg-rose-500" },
  { key: "show_rate", label: "Show rate (esitati)", tooltip: "Effettuati ÷ (effettuati + no-show) × 100 — gli appuntamenti da esitare non contano", icon: CalendarCheck, format: "percent", target: 75, accentClass: "text-cyan-600 dark:text-cyan-400", borderClass: "border-l-cyan-500", progressClass: "[&>div]:bg-cyan-500" },
];

export const DashboardStrategicKPI = memo(function DashboardStrategicKPI({ kpi, kpiPrev, isLoading }: Props) {
  const t = useT();
  if (isLoading) {
    return (
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {STRATEGIC_CARDS.map(c => (
          <Card key={c.key} className="rounded-2xl border-border p-3 sm:p-5 shadow-sm">
            <Skeleton className="h-4 w-24 mb-3" />
            <Skeleton className="h-10 w-20 mb-2" />
            <Skeleton className="h-2 w-full" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {STRATEGIC_CARDS.map(c => {
          // un tasso senza base (nessuna opportunità chiusa, nessun appuntamento con
          // l'esito) non è 0%: è «nessun dato», senza confronto e senza barra
          const tassi = tassiDashboard(kpi);
          const tassiPrima = tassiDashboard(kpiPrev);
          const valoreTasso = c.key === "close_rate" ? tassi.vinteSuChiuse : c.key === "show_rate" ? tassi.showRateEsitati : undefined;
          const primaTasso = c.key === "close_rate" ? tassiPrima.vinteSuChiuse : c.key === "show_rate" ? tassiPrima.showRateEsitati : undefined;
          const value: number | null = valoreTasso !== undefined ? valoreTasso : Number(kpi?.[c.key] ?? 0);
          // senza un valore del periodo precedente (forecast) niente confronto:
          // contro zero dava sempre «100% vs prec.»
          // la pipeline e il forecast sono una foto di oggi: niente confronto col periodo prima
          const prevRaw = c.key === "pipeline_active_value" || c.key === "forecast_30d" ? null : primaTasso !== undefined ? primaTasso : kpiPrev?.[c.key];
          // base 0 nel periodo prima: nessuna variazione (era «100% vs prec.»)
          const delta = prevRaw == null || value === null ? null : calcDelta(value, Number(prevRaw));
          const Icon = c.icon;
          const targetPct = c.target && value !== null ? Math.min((value / c.target) * 100, 100) : null;

          return (
            <Tooltip key={c.key}>
              <TooltipTrigger asChild>
                {/* Telefono: nome, cifra e variazione; via icona e barra dell'obiettivo. */}
                <Card className={cn("cursor-default overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-card to-muted/40 p-3 sm:p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md max-sm:rounded-xl max-sm:px-3 max-sm:py-2", c.borderClass)}>
                  <div className="mb-2 flex items-start justify-between gap-2 max-sm:mb-0.5">
                    <span className="truncate text-[10px] font-bold uppercase tracking-wider sm:tracking-[0.16em] text-muted-foreground">{t(c.label)}</span>
                    <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-xl bg-card shadow-sm ring-1 ring-border max-sm:hidden">
                      <Icon className={cn("h-4 w-4", c.accentClass)} />
                    </span>
                  </div>
                  <div className="mb-1 truncate text-lg font-black tracking-tight text-foreground max-sm:mb-0 max-sm:text-base">{formatValue(value, c.format)}</div>
                  {delta ? (
                  <div className={cn("mb-2 flex items-center gap-1 text-xs font-semibold max-sm:mb-0 max-sm:text-[11px]",
                    delta.direction === "up" && "text-emerald-600 dark:text-emerald-400",
                    delta.direction === "down" && "text-red-600 dark:text-red-400",
                    delta.direction === "flat" && "text-muted-foreground"
                  )}>
                    {delta.direction === "up" && <TrendingUp className="h-3.5 w-3.5 flex-shrink-0" />}
                    {delta.direction === "down" && <TrendingDown className="h-3.5 w-3.5 flex-shrink-0" />}
                    {delta.direction === "flat" && <Minus className="h-3.5 w-3.5 flex-shrink-0" />}
                    <span className="truncate">{t("{value}% vs prec.", { value: String(delta.value ?? "") })}</span>
                  </div>
                  ) : (
                    <div className="mb-2 text-xs text-muted-foreground max-sm:mb-0 max-sm:text-[11px]">&nbsp;</div>
                  )}
                  {targetPct !== null && (
                    <div className="space-y-1 max-sm:hidden">
                      <div className="flex justify-between gap-1 text-[10px] text-muted-foreground">
                        <span className="truncate">{t("Target: {valore}", { valore: formatValue(c.target!, c.format) })}</span>
                        <span className="flex-shrink-0">{Math.round(targetPct)}%</span>
                      </div>
                      <Progress value={targetPct} className={cn("h-1.5", c.progressClass)} />
                    </div>
                  )}
                </Card>
              </TooltipTrigger>
              <TooltipContent><p>{t(c.tooltip)}</p></TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </TooltipProvider>
  );
});
