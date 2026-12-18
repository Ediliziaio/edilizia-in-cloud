import { memo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { BarChart3, Zap, Clock, ArrowRightLeft, Gauge, TrendingUp, Scale } from "lucide-react";
import type { KpiData } from "@/hooks/useMarketingDashboard";
import { fmtCur } from "./utils";
import { tassiDashboard } from "./tassiDashboard";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  kpi: KpiData | undefined;
  isLoading: boolean;
}

export const DashboardForecast = memo(function DashboardForecast({ kpi, isLoading }: Props) {
  const t = useT();
  if (isLoading) {
    return (
      <Card>
        <CardHeader><CardTitle className="text-base">{t("Forecast & Pipeline")}</CardTitle></CardHeader>
        <CardContent><Skeleton className="h-32 w-full" /></CardContent>
      </Card>
    );
  }

  const pipeline = Number(kpi?.pipeline_active_value ?? 0);
  const weightedPipeline = Number(kpi?.weighted_pipeline ?? 0);
  const forecast = Number(kpi?.forecast_30d ?? 0);
  const forecastMin = Number(kpi?.forecast_min ?? 0);
  const forecastMax = Number(kpi?.forecast_max ?? 0);
  const avgFirstContact = Number(kpi?.avg_time_to_first_contact ?? 0);
  const avgLeadToWon = Number(kpi?.avg_lead_to_won_days ?? 0);
  const medianLeadToWon = Number(kpi?.median_lead_to_won_days ?? 0);
  const avgTimeInPipeline = Number(kpi?.avg_time_to_close ?? 0);
  const salesVelocity = Number(kpi?.sales_velocity ?? 0);
  const rpl = Number(kpi?.rpl ?? 0);
  // Le tre conversioni con le definizioni comuni (fissati ÷ lead, contratti ÷
  // svolti, contratti ÷ lead), dagli stessi conteggi della RPC: senza lead o
  // senza appuntamenti svolti il tasso non c'è («—»), prima era «0%».
  const comuni = tassiDashboard(kpi).comuni;
  const unDecimale = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);
  const leadToAppt = unDecimale(comuni.tassoFissaggio);
  const apptToContract = unDecimale(comuni.tassoChiusura);
  const leadToContract = unDecimale(comuni.conversioneLeadContratto);
  // Oltre il 100% non è una conversione: i contratti non passano tutti da un
  // appuntamento (41 contratti su 1 appuntamento diceva «4100%»).
  const tasso = (v: number | null) => (v === null || v > 100 ? "—" : `${v}%`);
  const oltre = (v: number | null) => (v !== null && v > 100 ? "Più arrivi che partenze: non tutti passano da questa fase" : undefined);

  return (
    <TooltipProvider delayDuration={200}>
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-violet-500" />
            <CardTitle className="text-base">{t("Forecast & Pipeline")}</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          {/* Pipeline + Forecast */}
          <div className="grid grid-cols-2 gap-4">
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="rounded-lg border p-4 cursor-default">
                  <div className="flex items-center gap-2 mb-1">
                    <BarChart3 className="h-4 w-4 text-blue-500" />
                    <span className="text-xs font-semibold text-muted-foreground uppercase">{t("Pipeline Attiva")}</span>
                  </div>
                  <div className="text-2xl font-black">{fmtCur(pipeline)}</div>
                  {weightedPipeline > 0 && (
                    <div className="text-[10px] text-muted-foreground mt-1 flex items-center gap-1 max-md:text-[11px]">
                      <Scale className="h-3 w-3" />
                      {t("Pesata:")} {fmtCur(weightedPipeline)}
                    </div>
                  )}
                </div>
              </TooltipTrigger>
              <TooltipContent><p>{t("Pipeline: valore opportunità aperte. Pesata: ponderata per probabilità di chiusura in base allo stage.")}</p></TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="rounded-lg border p-4 cursor-default">
                  <div className="flex items-center gap-2 mb-1">
                    <Zap className="h-4 w-4 text-violet-500" />
                    <span className="text-xs font-semibold text-muted-foreground uppercase">{t("Forecast 30gg")}</span>
                  </div>
                  <div className="text-2xl font-black">{fmtCur(forecast)}</div>
                  {forecast > 0 && (
                    <div className="text-[10px] text-muted-foreground mt-1 max-md:text-[11px]">{t("Range: {forecastMin} – {forecastMax}", { forecastMin: fmtCur(forecastMin), forecastMax: fmtCur(forecastMax) })}</div>
                  )}
                </div>
              </TooltipTrigger>
              <TooltipContent><p>{t("Tasso chiusura × Ticket medio × Opportunità avanzate (±20%)")}</p></TooltipContent>
            </Tooltip>
          </div>

          {/* Sales Velocity + RPL */}
          <div className="grid grid-cols-2 gap-4">
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="rounded-lg border p-4 cursor-default">
                  <div className="flex items-center gap-2 mb-1">
                    <Gauge className="h-4 w-4 text-emerald-500" />
                    <span className="text-xs font-semibold text-muted-foreground uppercase">{t("Sales Velocity")}</span>
                  </div>
                  <div className="text-2xl font-black">{fmtCur(salesVelocity)}<span className="text-sm font-medium text-muted-foreground">/gg</span></div>
                </div>
              </TooltipTrigger>
              <TooltipContent><p>{t("(Opp. aperte × Win Rate × Ticket Medio) / Ciclo Medio. Velocità di generazione fatturato.")}</p></TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <div className="rounded-lg border p-4 cursor-default">
                  <div className="flex items-center gap-2 mb-1">
                    <TrendingUp className="h-4 w-4 text-amber-500" />
                    <span className="text-xs font-semibold text-muted-foreground uppercase">{t("Revenue / Lead")}</span>
                  </div>
                  <div className="text-2xl font-black">{fmtCur(rpl)}</div>
                </div>
              </TooltipTrigger>
              <TooltipContent><p>{t("Fatturato totale / Lead nuovi. Valore economico medio per lead acquisito.")}</p></TooltipContent>
            </Tooltip>
          </div>

          {/* Conversion Rates */}
          <div className="grid grid-cols-3 gap-3">
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-center">
              <ArrowRightLeft className="h-3.5 w-3.5 mx-auto mb-1 text-muted-foreground" />
              <div className="text-lg font-bold" title={oltre(leadToAppt)}>{tasso(leadToAppt)}</div>
              <div className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("Lead → App.")}</div>
            </div>
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-center">
              <ArrowRightLeft className="h-3.5 w-3.5 mx-auto mb-1 text-muted-foreground" />
              <div className="text-lg font-bold" title={oltre(apptToContract)}>{tasso(apptToContract)}</div>
              <div className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("App. → Contratto")}</div>
            </div>
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-center">
              <ArrowRightLeft className="h-3.5 w-3.5 mx-auto mb-1 text-muted-foreground" />
              <div className="text-lg font-bold" title={oltre(leadToContract)}>{tasso(leadToContract)}</div>
              <div className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("Lead → Contratto")}</div>
            </div>
          </div>

          {/* Ciclo di Vendita */}
          <div>
            <div className="text-xs font-semibold text-muted-foreground uppercase mb-2">{t("Ciclo di Vendita")}</div>
            <div className="grid grid-cols-2 gap-3">
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex items-center gap-3 p-3 rounded-lg border cursor-default">
                    <Clock className="h-4 w-4 text-orange-500 shrink-0" />
                    <div>
                      <div className="text-sm font-bold">{avgFirstContact}h</div>
                      <div className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("1° Contatto")}</div>
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent><p>{t("Tempo medio dalla creazione lead al primo contatto")}</p></TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex items-center gap-3 p-3 rounded-lg border cursor-default">
                    <Clock className="h-4 w-4 text-blue-500 shrink-0" />
                    <div>
                      <div className="text-sm font-bold">{t("{days_stalled}gg", { days_stalled: String(avgLeadToWon ?? "") })}</div>
                      <div className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("Lead → Won (media)")}</div>
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent><p>{t("Media giorni dalla creazione del lead alla chiusura contratto")}</p></TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex items-center gap-3 p-3 rounded-lg border cursor-default">
                    <Clock className="h-4 w-4 text-violet-500 shrink-0" />
                    <div>
                      <div className="text-sm font-bold">{t("{days_stalled}gg", { days_stalled: String(medianLeadToWon ?? "") })}</div>
                      <div className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("Lead → Won (mediana)")}</div>
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent><p>{t("Mediana giorni lead→won. Più affidabile della media, non distorta da outlier.")}</p></TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="flex items-center gap-3 p-3 rounded-lg border cursor-default">
                    <Clock className="h-4 w-4 text-green-500 shrink-0" />
                    <div>
                      <div className="text-sm font-bold">{t("{days_stalled}gg", { days_stalled: String(avgTimeInPipeline ?? "") })}</div>
                      <div className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("Tempo in Pipeline")}</div>
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent><p>{t("Tempo medio dalla creazione opportunità alla chiusura (won)")}</p></TooltipContent>
              </Tooltip>
            </div>
          </div>
        </CardContent>
      </Card>
    </TooltipProvider>
  );
});
