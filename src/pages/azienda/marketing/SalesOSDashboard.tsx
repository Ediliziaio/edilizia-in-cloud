import { previsioneMensile } from "@/lib/reporting/commercialPerformanceReport";
import { PipelineOggi, usePipelineOggi } from "@/components/reporting/PipelineOggi";
import React, { useEffect, useState, useMemo } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useEsportaClientiAuthorization } from "@/hooks/useEsportaClientiAuthorization";
import {
  useWeightedPipeline,
  useSalesForecast,
  useStalledOpportunities,
  useSalesVelocity,
  useConversionBySource,
  useTopLeads,
  useQuoteRevenue,
  useRecalculateAllLeadScores,
  salesOSKeys,
} from "@/hooks/useSalesOS";
import { useQueryClient } from "@tanstack/react-query";
import { addDays, format } from "date-fns";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { usePipelines } from "@/hooks/useOpportunitiesData";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  ComposedChart,
  Area,
  Line,
  CartesianGrid,
  Legend,
} from "recharts";
import {
  TrendingUp,
  AlertTriangle,
  Users,
  Target,
  Zap,
  Loader2,
  Receipt,
  FileSignature,
  Percent,
  Download,
  ArrowRight,
  Flame,
  Clock3,
  Gauge,
} from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { COLORI_GRAFICO, StatGrafico, TESTO_ASSE, TooltipScheda, defsGrafico, euroAsse, testoLegenda } from "@/components/charts/grafici/comune";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { DealHealthOverview } from "@/components/opportunities/DealHealthOverview";
import { exportToCSV } from "@/lib/csvExport";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LeadScoringConfigForm } from "@/components/marketing/LeadScoringConfigForm";
import { RefreshCw, Settings2 } from "lucide-react";
import { getPeriodRange, PERIOD_OPTIONS, type SalesOSPeriod } from "@/lib/salesOSPeriod";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { RigaMobile } from "@/components/mobile/FiltriMobile";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// ─── Utilities ───────────────────────────────────────────────────────────────

// Un valore che non si può calcolare (nessuna vendita chiusa nel periodo) si
// mostra come «—», non come 0: uno zero sembra un risultato.
const fmt = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : new Intl.NumberFormat(intlCampo(), {
        style: "currency",
        currency: "EUR",
        maximumFractionDigits: 0, useGrouping: "always" }).format(v);

const pct = (v: number | null | undefined) =>
  v == null || !Number.isFinite(v)
    ? "—"
    : `${v.toLocaleString(intlCampo(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

function severityLabel(daysStalled: number, threshold: number) {
  if (daysStalled >= threshold * 2) return { label: "Critica", variant: "destructive" as const };
  if (daysStalled >= threshold) return { label: "Da riprendere", variant: "secondary" as const };
  return { label: "Monitorare", variant: "outline" as const };
}

type SalesOSCommandTarget = "stalled" | "config" | "lead" | "quotes" | "pipeline";
const SALES_OS_TABS = ["pipeline", "stalled", "team", "analisi", "config"] as const;
type SalesOSTab = (typeof SALES_OS_TABS)[number];

type SalesOSCommandAction = {
  key: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  value: string;
  detail: string;
  action: string;
  target: SalesOSCommandTarget;
  tone: string;
  badge?: string;
};

function leadHasUsefulScore(lead?: { lead_score?: number | null } | null) {
  const score = Number(lead?.lead_score ?? 0);
  return Number.isFinite(score) && score > 0;
}

function isSalesOSTab(value: string | null): value is SalesOSTab {
  return SALES_OS_TABS.includes(value as SalesOSTab);
}

function buildSalesOSCommandActions({
  staleCount,
  criticalStalledCount,
  topLeadName,
  topLeadScore,
  hasUsefulLeadScore,
  weightedForecast,
  salesVelocity,
  openOpportunities,
  actualRevenue,
  signedQuotesCount,
  activeQuotesValue,
  activeQuotesCount,
}: {
  staleCount: number;
  criticalStalledCount: number;
  topLeadName?: string | null;
  topLeadScore: number;
  hasUsefulLeadScore: boolean;
  weightedForecast: number;
  salesVelocity: number;
  openOpportunities: number;
  actualRevenue: number;
  signedQuotesCount: number;
  activeQuotesValue: number;
  activeQuotesCount: number;
}): SalesOSCommandAction[] {
  const actions: SalesOSCommandAction[] = [
    {
      key: "stalled",
      icon: criticalStalledCount > 0 ? AlertTriangle : Clock3,
      title: staleCount > 0 ? "Recupera opportunità ferme" : "Follow-up sotto controllo",
      value: String(staleCount),
      detail:
        criticalStalledCount > 0
          ? `${criticalStalledCount} critiche`
          : staleCount > 0
            ? "Da richiamare"
            : "Nessuna oltre soglia",
      action: staleCount > 0 ? "Apri ferme" : "Vai alla pipeline",
      target: staleCount > 0 ? "stalled" : "pipeline",
      tone: criticalStalledCount > 0 ? "text-red-600" : "text-emerald-600",
      badge: criticalStalledCount > 0 ? "Priorità" : "OK",
    },
  ];

  actions.push(
    hasUsefulLeadScore
      ? {
          key: "lead",
          icon: Flame,
          title: "Lead ad alta priorità",
          value: String(topLeadScore),
          detail: topLeadName ?? "Lead selezionato",
          action: "Apri lead",
          target: "lead",
          tone: "text-orange-600",
          badge: "Score",
        }
      : {
          key: "lead-scoring",
          icon: Settings2,
          title: "Score da configurare",
          value: "N/D",
          detail: "I contatti hanno score 0",
          action: "Config scoring",
          target: "config",
          tone: "text-slate-600",
          badge: "Setup",
        },
  );

  // 15/11/2026: la scheda c'è solo quando c'è da fare (pipeline senza firme). Il ricavo firmato
  // è già nel riquadro in cima (e, al telefono, nei numeri del comando): era scritto due volte.
  if (actualRevenue <= 0 && (salesVelocity > 0 || activeQuotesValue > 0 || openOpportunities > 0))
    actions.push({
          key: "revenue-gap",
          icon: Receipt,
          title: "Trasforma pipeline in firme",
          value: fmt(actualRevenue),
          detail:
            activeQuotesCount > 0
              ? `${activeQuotesCount} preventivi attivi`
              : "Nessuna firma nel periodo",
          action: "Apri preventivi",
          target: "quotes",
          tone: "text-amber-700",
          badge: "Ricavo firmato",
        });

  actions.push({
    key: "forecast",
    icon: TrendingUp,
    title: weightedForecast > 0 ? "Proteggi forecast" : "Forecast da alimentare",
    value: fmt(weightedForecast),
    detail:
      weightedForecast > 0
        ? "Pesato sui prossimi 3 mesi"
        : "Mancano valore o data di chiusura",
    action: "Lavora pipeline",
    target: "pipeline",
    tone: "text-primary",
    badge: "3 mesi",
  });

  return actions;
}

// ─── WidgetState: loading / error / empty helper (Sprint 1.3) ──────────────
function WidgetState({
  loading, error, empty, loadingText = "Caricamento...", emptyText = "Nessun dato", height = 200,
}: {
  loading?: boolean; error?: Error | null | unknown; empty?: boolean;
  loadingText?: string; emptyText?: string; height?: number;
}) {
  const t = useT();
  const baseClass = `flex items-center justify-center`;
  const hStyle = { minHeight: `${height}px` };
  if (loading) {
    return (
      <div className={baseClass} style={hStyle}>
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
        <span className="ml-2 text-sm text-muted-foreground">{loadingText}</span>
      </div>
    );
  }
  if (error) {
    const msg = (error as { message?: string })?.message ?? "Errore caricamento dati";
    return (
      <div className={`${baseClass} flex-col gap-2 px-4 text-center`} style={hStyle}>
        <AlertTriangle className="h-5 w-5 text-red-500" />
        <p className="text-sm text-red-600 font-medium">{t("Impossibile caricare i dati")}</p>
        <p className="text-xs text-muted-foreground max-w-xs break-words">{msg}</p>
      </div>
    );
  }
  if (empty) {
    return (
      <div className={`${baseClass} text-sm text-muted-foreground`} style={hStyle}>
        {emptyText}
      </div>
    );
  }
  return null;
}

function useSlowQueryFallback(isLoading: boolean, timeoutMs = 3500) {
  const [timedOut, setTimedOut] = useState(false);

  if (!isLoading && timedOut) setTimedOut(false);
  useEffect(() => {
    if (!isLoading) return;

    const timer = window.setTimeout(() => setTimedOut(true), timeoutMs);
    return () => window.clearTimeout(timer);
  }, [isLoading, timeoutMs]);

  return isLoading && timedOut;
}

// ─── SalesVelocityCard ────────────────────────────────────────────────────────

function SalesVelocityCard({ companyId, daysBack, periodLabel, pipelineId, onAllarga }: { companyId: string; daysBack: number; periodLabel: string; pipelineId?: string; onAllarga?: () => void }) {
  const t = useT();
  const { data: velocity, isLoading, isError, error } = useSalesVelocity(companyId, daysBack, pipelineId);
  const showSlowFallback = useSlowQueryFallback(isLoading);
  const showLoading = isLoading && !showSlowFallback;

  if (showLoading || isError || !velocity) {
    return (
      <Card>
        <CardContent>
          <WidgetState
            loading={showLoading}
            error={isError ? error : null}
            empty={showSlowFallback || (!isLoading && !isError && !velocity)}
            loadingText={t("Calcolo velocità...")}
            emptyText={showSlowFallback ? t("Dati non arrivati: Sales OS resta utilizzabile.") : t("Nessun dato disponibile")}
            height={100}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Zap className="h-4 w-4 text-primary" />
          {t("Velocity stimata da pipeline")}
          <span className="text-xs text-muted-foreground font-normal">({periodLabel.toLowerCase()})</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-lg font-bold" title={t("Valore della pipeline aperta × tasso di chiusura ÷ ciclo medio di vendita")}>
          {fmt(velocity.sales_velocity)}
          <span className="text-sm font-normal text-muted-foreground ml-1">/giorno</span>
        </div>
        {velocity.sales_velocity == null && (
          <p className="text-xs text-muted-foreground mt-0.5">
            {t("Nessuna vendita chiusa nel periodo")}
            {onAllarga && (
              <>
                {" · "}
                <button type="button" onClick={onAllarga} className="font-medium text-primary hover:underline">{t("guarda gli ultimi 12 mesi")}</button>
              </>
            )}
          </p>
        )}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-3 text-sm">
          <div>
            <p className="font-semibold">{velocity.open_opportunities}</p>
            <span className="text-muted-foreground">{t("Opp. aperte")}</span>
          </div>
          <div>
            <p className="font-semibold">{pct(velocity.win_rate)}</p>
            <span className="text-muted-foreground">{t("Tasso di chiusura")}</span>
          </div>
          <div>
            <p className="font-semibold">{fmt(velocity.avg_deal_size)}</p>
            <span className="text-muted-foreground">{t("Ticket medio")}</span>
          </div>
          <div>
            <p className="font-semibold">{velocity.avg_cycle_days == null ? "—" : t("{avg_cycle_days} gg", { avg_cycle_days: velocity.avg_cycle_days.toLocaleString(intlCampo()) })}</p>
            <span className="text-muted-foreground">{t("Ciclo medio")}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── ExportCsvButton helper (Sprint 4) ────────────────────────────────────────

function ExportCsvButton({
  disabled,
  onClick,
}: {
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      // v8.6.75 (LOOP-AZ-6) — h-9 mobile (Apple HIG min tap), h-7 desktop.
      // Telefono: niente esportazioni.
      className="h-9 md:h-7 gap-1 text-xs max-sm:hidden"
      onClick={onClick}
      disabled={disabled}
    >
      <Download className="h-3.5 w-3.5" /> CSV
    </Button>
  );
}

// ─── QuoteRevenueCard (Sprint 3) — ricavo effettivo da preventivi ─────────────

function QuoteRevenueCard({
  companyId,
  dateFrom,
  dateTo,
  periodLabel,
  pipelineId,
}: {
  companyId: string;
  dateFrom: string;
  dateTo: string;
  periodLabel: string;
  pipelineId?: string;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { data, isLoading, isError, error } = useQuoteRevenue(companyId, dateFrom, dateTo, pipelineId);
  const showSlowFallback = useSlowQueryFallback(isLoading);
  const showLoading = isLoading && !showSlowFallback;

  if (showLoading || isError || !data) {
    return (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <Receipt className="h-4 w-4 text-primary" />
            {t("Ricavo firmato (IVA esclusa)")}
            <span className="text-xs text-muted-foreground font-normal">({periodLabel.toLowerCase()})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <WidgetState
            loading={showLoading}
            error={isError ? error : null}
            empty={showSlowFallback || (!isLoading && !isError && !data)}
            loadingText={t("Calcolo ricavo...")}
            emptyText={showSlowFallback ? t("Dati non arrivati: Sales OS resta utilizzabile.") : t("Nessun dato preventivi")}
            height={100}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium flex items-center gap-2">
          <Receipt className="h-4 w-4 text-primary" />
          {t("Ricavo firmato (IVA esclusa)")}
          <span className="text-xs text-muted-foreground font-normal">({periodLabel.toLowerCase()})</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="text-lg font-bold">{fmt(data.actual_revenue)}</div>
        <p className="text-xs text-muted-foreground mt-0.5">{t("{signed_quotes_count} preventivi firmati · ticket medio {avg_signed_ticket}", { signed_quotes_count: String(data.signed_quotes_count ?? ""), avg_signed_ticket: fmt(data.avg_signed_ticket) })}</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4 mt-1 text-sm">
          <button
            onClick={() => navigate(`/azienda/marketing/preventivi?stato=in_corso`)}
            className="text-left rounded-md hover:bg-muted/50 p-1 -m-1 transition"
          >
            <p className="font-semibold flex items-center gap-1">
              <FileSignature className="h-3.5 w-3.5 text-amber-500" />
              {fmt(data.active_quotes_value)}
            </p>
            <span className="text-muted-foreground text-xs">{t("{active_quotes_count} preventivi inviati", { active_quotes_count: String(data.active_quotes_count ?? "") })}</span>
          </button>
          <button
            onClick={() => navigate(`/azienda/marketing/opportunita?status=open`)}
            className="text-left rounded-md hover:bg-muted/50 p-1 -m-1 transition"
          >
            <p className="font-semibold">{data.opportunities_with_quote}</p>
            <span className="text-muted-foreground text-xs">
              {t("Opp. con preventivo attivo")}
            </span>
          </button>
          <div>
            <p className="font-semibold flex items-center gap-1">
              <Percent className="h-3.5 w-3.5 text-emerald-600" />
              {pct(data.acceptance_rate)}
            </p>
            <span className="text-muted-foreground text-xs">
              {t("Tasso di accettazione")}
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── SalesFocusPanel — priorità operative del venditore ──────────────────────

function SalesFocusPanel({
  companyId,
  daysBack,
  dateFrom,
  dateTo,
  periodLabel,
  onOpenStalled,
  onOpenConfig,
  pipelineId,
}: {
  companyId: string;
  daysBack: number;
  dateFrom: string;
  dateTo: string;
  periodLabel: string;
  onOpenStalled: () => void;
  onOpenConfig: () => void;
  pipelineId?: string;
}) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: velocity, isError: erroreVelocity } = useSalesVelocity(companyId, daysBack, pipelineId);
  const { data: stalled, isLoading: stalledLoading, isError: erroreFerme } = useStalledOpportunities(companyId, pipelineId);
  const { data: leads, isLoading: leadsLoading, isError: erroreLead } = useTopLeads(companyId, 1);
  const { data: forecast, isError: erroreForecast } = usePrevisioneReport(companyId,pipelineId);
  const { data: quoteRevenue, isError: errorePreventivi } = useQuoteRevenue(companyId, dateFrom, dateTo, pipelineId);
  // Un numero che non è arrivato non è uno zero: prima una lettura fallita
  // delle opportunità ferme diceva «Follow-up sotto controllo — OK».
  const nonArrivati: Partial<Record<SalesOSCommandAction["key"], boolean>> = {
    stalled: erroreFerme,
    lead: erroreLead,
    "lead-scoring": erroreLead,
    forecast: erroreForecast,
    "revenue-gap": errorePreventivi,
    "signed-revenue": errorePreventivi,
  };
  const qualcosaNonArrivato = erroreVelocity || erroreFerme || erroreLead || erroreForecast || errorePreventivi;

  const criticalStalled = (stalled ?? []).filter((opp) => opp.days_stalled >= opp.stalled_threshold * 2);
  const nextLead = leads?.[0];
  const hasUsefulLeadScore = leadHasUsefulScore(nextLead);
  const weightedForecast = !forecast||forecast.some(item=>item.weighted_revenue==null)?null:forecast.reduce((sum,item)=>sum+item.weighted_revenue,0);
  const staleCount = stalled?.length ?? 0;
  const actualRevenue = quoteRevenue?.actual_revenue ?? null;
  const activeQuotesValue = quoteRevenue?.active_quotes_value ?? null;
  const activeQuotesCount = quoteRevenue?.active_quotes_count ?? 0;

  const commandActions = buildSalesOSCommandActions({
    staleCount,
    criticalStalledCount: criticalStalled.length,
    topLeadName: nextLead?.full_name,
    topLeadScore: Number(nextLead?.lead_score ?? 0),
    hasUsefulLeadScore,
    weightedForecast,
    salesVelocity: velocity?.sales_velocity ?? 0,
    openOpportunities: velocity?.open_opportunities ?? 0,
    actualRevenue,
    signedQuotesCount: quoteRevenue?.signed_quotes_count ?? 0,
    activeQuotesValue,
    activeQuotesCount,
  });

  const NON_ARRIVATO = "Dati non arrivati";
  const metrics = [
    // 14/11/2026: velocity e ricavo firmato stanno già nei due riquadri in cima,
    // che il telefono non mostra: qui li vede solo il telefono.
    {
      soloTelefono: true,
      label: t("Velocity stimata"),
      value: velocity ? (velocity.sales_velocity == null ? "—" : `${fmt(velocity.sales_velocity)}/giorno`) : erroreVelocity ? "—" : "...",
      detail: erroreVelocity ? NON_ARRIVATO : `${velocity?.open_opportunities ?? 0} opportunità aperte`,
    },
    {
      soloTelefono: true,
      label: t("Ricavo firmato"),
      value: quoteRevenue ? fmt(actualRevenue) : errorePreventivi ? "—" : "...",
      detail: errorePreventivi ? NON_ARRIVATO : `${quoteRevenue?.signed_quotes_count ?? 0} preventivi firmati`,
    },
    // 15/11/2026: il forecast pesato sta già nella scheda «Proteggi forecast» qui sotto.
    {
      label: t("Opportunità aperte"),
      value: velocity ? String(velocity.open_opportunities) : erroreVelocity ? "—" : "...",
      detail: erroreVelocity ? NON_ARRIVATO : t("in tutte le fasi"),
    },
    {
      label: t("Preventivi aperti"),
      value: quoteRevenue ? fmt(activeQuotesValue) : errorePreventivi ? "—" : "...",
      detail: errorePreventivi ? NON_ARRIVATO : t("{activeQuotesCount} inviati da chiudere", { activeQuotesCount: String(activeQuotesCount ?? "") }),
    },
  ];

  const handleCommandClick = (target: SalesOSCommandTarget) => {
    if (target === "stalled") {
      onOpenStalled();
      return;
    }
    if (target === "config") {
      onOpenConfig();
      return;
    }
    if (target === "lead") {
      navigate(nextLead ? `/azienda/marketing/contatti/${nextLead.id}` : "/azienda/marketing/contatti");
      return;
    }
    if (target === "quotes") {
      navigate("/azienda/marketing/preventivi?stato=in_corso");
      return;
    }
    navigate("/azienda/marketing/opportunita?status=open");
  };

  return (
    // Telefono: senza riquadro esterno, i numeri e le azioni stanno a filo pagina.
    <Card className="border-slate-200 shadow-sm max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
      <CardHeader className="pb-3 max-sm:px-0 max-sm:pb-2 max-sm:pt-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base max-sm:text-sm">
              <Gauge className="h-4 w-4 text-orange-600 max-sm:hidden" />
              {t("Comando commerciale di oggi")}
            </CardTitle>
          </div>
          <Badge variant="secondary" className="max-sm:hidden">{periodLabel}</Badge>
        </div>
      </CardHeader>
      <CardContent className="max-sm:p-0">
        {/* 15/11/2026: da computer i numeri del comando erano tutti ripetuti (ricavo firmato e
            preventivi aperti nei riquadri in cima, forecast nella scheda «Proteggi forecast»):
            restano al telefono, dove i riquadri in cima non ci sono. */}
        <div className="grid gap-4 max-sm:gap-3">
          <div className="rounded-lg border bg-muted/20 p-4 sm:hidden max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1 max-sm:mt-0 max-sm:grid-cols-2 max-sm:gap-2">
              {metrics.map((metric) => (
                <div key={metric.label} className={`rounded-md bg-background p-3 max-sm:border max-sm:px-2.5 max-sm:py-2 ${metric.soloTelefono ? "sm:hidden" : ""}`}>
                  <p className="text-[11px] font-medium text-muted-foreground">{metric.label}</p>
                  <p className="mt-1 text-lg font-semibold leading-tight max-sm:mt-0.5 max-sm:text-base">{metric.value}</p>
                  <p className="mt-1 text-xs text-muted-foreground max-sm:hidden">{metric.detail}</p>
                </div>
              ))}
            </div>
            {qualcosaNonArrivato && (
              <div className="mt-3 flex items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                <span>{t("Alcuni numeri non sono arrivati: quelli con «—» non sono zeri.")}</span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 shrink-0"
                  onClick={() => queryClient.invalidateQueries({ queryKey: salesOSKeys.all })}
                >
                  {t("Riprova")}
                </Button>
              </div>
            )}
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between gap-3 max-sm:mb-1.5">
              <div>
                <p className="text-sm font-semibold max-sm:text-[13px]">{t("Cosa fare adesso")}</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 max-sm:gap-2">
              {commandActions.map((voce) => {
                const item = nonArrivati[voce.key]
                  ? { ...voce, icon: AlertTriangle, value: "—", detail: t("Dati non arrivati: riprova tra poco."), tone: "text-red-600", badge: "Errore" }
                  : voce;
                const Icon = item.icon;
                const displayValue =
                  (item.key === "stalled" && stalledLoading) || (item.key === "lead-scoring" && leadsLoading)
                    ? "..."
                    : item.value;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleCommandClick(item.target)}
                    // Telefono: titolo, cifra e azione; senza icona, etichetta né spiegazione.
                    // La configurazione del punteggio si fa dal computer: sul telefono la voce non c'è.
                    className={`group min-h-[132px] rounded-lg border bg-background p-4 text-left transition hover:border-primary/40 hover:bg-muted/30 focus:outline-none focus:ring-2 focus:ring-primary/30 max-sm:min-h-0 max-sm:border-slate-200 max-sm:px-3 max-sm:py-2.5 ${item.target === "config" ? "max-sm:hidden" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-3 max-sm:hidden">
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-muted p-2">
                          <Icon className={`h-4 w-4 ${item.tone}`} />
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          {item.badge}
                        </Badge>
                      </div>
                      <ArrowRight className="h-4 w-4 text-muted-foreground opacity-0 transition group-hover:opacity-100" />
                    </div>
                    <div className="mt-3 max-sm:mt-0 max-sm:flex max-sm:items-baseline max-sm:justify-between max-sm:gap-2">
                      <p className="text-sm font-semibold leading-tight max-sm:text-[13px]">{item.title}</p>
                      <p className="mt-1 text-xl font-bold leading-tight max-sm:mt-0 max-sm:shrink-0 max-sm:text-base">{displayValue}</p>
                      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground max-sm:hidden">{item.detail}</p>
                    </div>
                    <p className="mt-3 text-xs font-medium text-primary max-sm:mt-0.5">{item.action}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ─── WeightedPipelineChart ────────────────────────────────────────────────────

function WeightedPipelineChart({ companyId, pipelineId }: { companyId: string; pipelineId?: string }) {
  const t = useT();
  const { data: stages, isLoading, isError, error } = useWeightedPipeline(companyId, pipelineId);
  const navigate = useNavigate();
  const fermo = usePreferisceMenoMovimento();

  if (isLoading || isError || !stages || stages.length === 0) {
    return (
      <Card>
        <CardContent>
          <WidgetState
            loading={isLoading}
            error={isError ? error : null}
            empty={!isLoading && !isError && (!stages || stages.length === 0)}
            loadingText={t("Caricamento pipeline...")}
            emptyText={t("Nessuna opportunità aperta.")}
            height={240}
          />
        </CardContent>
      </Card>
    );
  }

  const chartData = stages.map((s) => ({
    name:
      s.stage_name.length > 12
        ? s.stage_name.slice(0, 12) + "…"
        : s.stage_name,
    stage_id: s.stage_id,
    pipeline_id: s.pipeline_id,
    "Valore totale": s.total_value==null?null:Math.round(s.total_value),
    "Valore pesato": s.weighted_value==null?null:Math.round(s.weighted_value),
    "N° opp": s.opportunity_count,
    "Prob %": s.avg_probability,
  }));

  const handleBarClick = (data: { pipeline_id?: string; stage_id?: string }) => {
    if (!data?.pipeline_id) return;
    const params = new URLSearchParams({
      pipeline: data.pipeline_id,
      status: "open",
    });
    navigate(`/azienda/marketing/opportunita?${params.toString()}`);
  };

  return (
    <div className="space-y-3">
      <ResponsiveContainer width="100%" height={250}>
        <BarChart data={chartData} barGap={-22} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} onClick={(e: any) => {
          const payload = e?.activePayload?.[0]?.payload;
          if (payload) handleBarClick(payload);
        }}>
          {defsGrafico("salesos-pipeline", { tot: "hsl(var(--muted-foreground))", pesato: COLORI_GRAFICO.blu })}
          <CartesianGrid fill="url(#salesos-pipeline-punti)" vertical={false} stroke="hsl(var(--border))" strokeDasharray="4 6" />
          <XAxis dataKey="name" tickLine={false} axisLine={false} tick={TESTO_ASSE} tickMargin={8} interval={0} />
          <YAxis tickLine={false} axisLine={false} tick={TESTO_ASSE} width={60} tickFormatter={euroAsse} />
          <Tooltip
            cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }}
            content={(p) => (
              <TooltipScheda
                active={p.active}
                label={p.label}
                payload={(p.payload ?? []).map((x) => ({ ...x, color: x.dataKey === "Valore pesato" ? COLORI_GRAFICO.blu : "hsl(var(--muted-foreground))" })) as never}
                extra={(r) => <span>{t("{valore} opportunità · probabilità media {valore2}%", { valore: String(r["N° opp"] ?? 0), valore2: Math.round(Number(r["Prob %"] ?? 0)) })}</span>}
              />
            )}
          />
          <Legend formatter={testoLegenda} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
          {/* Il pesato dentro il totale: la colonna chiara è quanto vale la fase, quella piena quanto ci si aspetta di chiudere. */}
          <Bar dataKey="Valore totale" fill="url(#salesos-pipeline-barra-tot)" fillOpacity={0.35} maxBarSize={30} radius={[6, 6, 0, 0]} style={{ cursor: "pointer" }} isAnimationActive={!fermo} />
          <Bar dataKey="Valore pesato" fill="url(#salesos-pipeline-barra-pesato)" maxBarSize={22} radius={[6, 6, 0, 0]} style={{ cursor: "pointer" }} isAnimationActive={!fermo} animationBegin={150} />
        </BarChart>
      </ResponsiveContainer>
      <div className="grid grid-cols-3 gap-3 rounded-xl border bg-muted/30 px-3 py-2">
        <StatGrafico etichetta={t("Valore pipeline")} valore={fmt(stages.some(s=>s.total_value==null)?null:stages.reduce((a,s)=>a+s.total_value,0))} nota={t("trattative aperte")} />
        <StatGrafico etichetta={t("Valore pesato")} valore={fmt(stages.some(s=>s.weighted_value==null)?null:stages.reduce((a,s)=>a+s.weighted_value,0))} nota={t("per la probabilità")} />
        <StatGrafico etichetta={t("Opportunità")} valore={String(stages.reduce((a, s) => a + s.opportunity_count, 0))} nota={t("in {n} fasi", { n: stages.length })} />
      </div>
    </div>
  );
}

// ─── SalesForecastChart ───────────────────────────────────────────────────────

function SalesForecastChart({ companyId, pipelineId }: { companyId: string; pipelineId?: string }) {
  const tr = useT();
  const { data: forecast, isLoading, isError, error, scadute, soloAggregato } = usePrevisioneReport(companyId,pipelineId);
  const fermo = usePreferisceMenoMovimento();
  const navigate = useNavigate();

  if (isLoading || isError || !forecast || forecast.length === 0) {
    return (
      <Card>
        <CardContent>
          <WidgetState
            loading={isLoading}
            error={isError ? error : null}
            empty={!isLoading && !isError && (!forecast || forecast.length === 0)}
            loadingText={tr("Calcolo forecast...")}
            emptyText={tr("Nessuna opportunità con data chiusura impostata.")}
            height={180}
          />
        </CardContent>
      </Card>
    );
  }

  const chartData = forecast.map((f) => ({
    mese: new Date(f.forecast_month).toLocaleDateString(intlCampo(), {
      month: "short",
      year: "2-digit",
    }),
    "Atteso": f.expected_revenue==null?null:Math.round(f.expected_revenue),
    "Pesato": f.weighted_revenue==null?null:Math.round(f.weighted_revenue),
    "N° opp": f.opportunity_count,
  }));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3 rounded-xl border bg-muted/30 px-3 py-2">
        <StatGrafico etichetta={tr("Pesato 3 mesi")} valore={chartData.some(r=>r.Pesato==null) ? "—" : fmt(chartData.reduce((a, r) => a + (r.Pesato??0), 0))} nota={tr("atteso × probabilità")} />
        <StatGrafico etichetta={tr("Atteso 3 mesi")} valore={chartData.some(r=>r.Atteso==null) ? "—" : fmt(chartData.reduce((a, r) => a + (r.Atteso??0), 0))} nota={tr("se chiudessero tutte")} />
        <StatGrafico etichetta={tr("Opportunità")} valore={String(chartData.reduce((a, r) => a + r["N° opp"], 0))} nota={tr("con data di chiusura")} />
      </div>
      {soloAggregato && <p className="text-xs">{tr("Previsione aggregata aziendale. Può includere chiusure scadute nel mese corrente.")}</p>}
      {!!scadute?.n && (
        <button
          type="button"
          onClick={() => navigate("/azienda/marketing/opportunita?status=open")}
          className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-left text-xs text-amber-900 hover:bg-amber-100 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
        >
          {scadute.n} {scadute.n === 1 ? tr("trattativa ha") : tr("trattative hanno")} {tr("la chiusura già passata (")}{fmt(scadute.valore)}{tr("). Escluse dalla previsione. Aggiorna la data")}
        </button>
      )}
      <ResponsiveContainer width="100%" height={210}>
        <ComposedChart data={chartData} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          {defsGrafico("salesos-forecast", { pesato: COLORI_GRAFICO.verde })}
          <CartesianGrid fill="url(#salesos-forecast-punti)" vertical={false} stroke="hsl(var(--border))" strokeDasharray="4 6" />
          <XAxis dataKey="mese" tickLine={false} axisLine={false} tick={TESTO_ASSE} tickMargin={8} />
          <YAxis tickLine={false} axisLine={false} tick={TESTO_ASSE} width={60} tickFormatter={euroAsse} />
          <Tooltip
            content={(p) => (
              <TooltipScheda
                active={p.active}
                label={p.label}
                payload={(p.payload ?? []).filter((x) => x.dataKey !== "area").map((x) => ({ ...x, color: x.dataKey === "Pesato" ? COLORI_GRAFICO.verde : "hsl(var(--muted-foreground))" })) as never}
              />
            )}
          />
          <Legend formatter={testoLegenda} iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11 }} />
          <Area type="monotone" dataKey="Pesato" name="area" stroke="none" fill="url(#salesos-forecast-sfuma-pesato)" legendType="none" tooltipType="none" activeDot={false} isAnimationActive={!fermo} />
          <Line type="monotone" dataKey="Atteso" stroke="hsl(var(--muted-foreground))" strokeWidth={1.5} strokeDasharray="5 5" dot={false} isAnimationActive={!fermo} />
          <Line type="monotone" dataKey="Pesato" stroke={COLORI_GRAFICO.verde} strokeWidth={2.5} filter="url(#salesos-forecast-ombra)" dot={{ r: 3, fill: COLORI_GRAFICO.verde, strokeWidth: 0 }} activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--background))" }} isAnimationActive={!fermo} animationDuration={900} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

// ─── StalledOpportunitiesPanel ────────────────────────────────────────────────

function StalledOpportunitiesPanel({ companyId, pipelineId }: { companyId: string; pipelineId?: string }) {
  const t = useT();
  const { data: stalled, isLoading, isError, error } = useStalledOpportunities(companyId, pipelineId);
  const navigate = useNavigate();
  // Opportunità con il nome del contatto: CSV solo con «Esporta Clienti».
  const { canExportClients: nativoEsporta, canEditMarketingOpportunities } = usePermissions();
  const esporta = useEsportaClientiAuthorization();
  const canExportClients = nativoEsporta && esporta.opportunita;
  const queryClient = useQueryClient();
  // 15/11/2026: le ferme si rimettono in moto in blocco: prossima azione, entro quando e la
  // data di chiusura prevista. Su Demo 2 66 trattative su 72 erano «da riprendere», quasi
  // tutte senza prossima azione né data di chiusura.
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [azione, setAzione] = useState("Richiamare il cliente");
  const [entro, setEntro] = useState(() => format(addDays(new Date(), 2), "yyyy-MM-dd"));
  const [chiusura, setChiusura] = useState("");
  const [salvo, setSalvo] = useState(false);
  const alterna = (id: string) =>
    setScelte((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const applica = async () => {
    if (!scelte.size || !azione.trim()) return;
    setSalvo(true);
    const { error: err } = await supabase
      .from("marketing_opportunities")
      .update({
        next_action: azione.trim(),
        next_action_date: entro || null,
        ...(chiusura ? { expected_close_date: chiusura } : {}),
      })
      .eq("company_id", companyId)
      .in("id", [...scelte]);
    setSalvo(false);
    if (err) {
      toast.error(t("Aggiornamento non riuscito: {message}", { message: String(err.message ?? "") }));
      return;
    }
    toast.success(t(scelte.size === 1 ? "{n} trattativa aggiornata" : "{n} trattative aggiornate", { n: scelte.size }));
    setScelte(new Set());
    queryClient.invalidateQueries({ queryKey: salesOSKeys.all });
  };

  const handleExport = async () => {
    if (!stalled?.length || !canExportClients) return;
    try {
      await registraEsportazioneCrm({
        companyId,
        oggetto: "opportunita_ferme",
        formato: "csv",
        righe: stalled.length,
        filtri: { pipeline: pipelineId },
      });
    } catch (err) {
      toast.error(messaggioEsportazioneNonRiuscita(err));
      return;
    }
    exportToCSV(
      stalled.map((s) => ({
        opportunita: s.opportunity_name,
        contatto: s.contact_name ?? "",
        stage: s.stage_name,
        giorni_ferma: String(s.days_stalled),
        threshold: String(s.stalled_threshold),
        valore: String(s.value ?? 0),
      })),
      [
        { key: "opportunita", label: "Opportunità" },
        { key: "contatto", label: "Contatto" },
        { key: "stage", label: "Stage" },
        { key: "giorni_ferma", label: "Ferma da (gg)" },
        { key: "threshold", label: "Threshold (gg)" },
        { key: "valore", label: "Valore (€)" },
      ],
      `opportunita-ferme-${new Date().toISOString().split("T")[0]}.csv`
    );
  };

  if (isLoading || isError) {
    return (
      <WidgetState
        loading={isLoading}
        error={isError ? error : null}
        loadingText={t("Analisi opportunità ferme...")}
        height={160}
      />
    );
  }

  if (!stalled || stalled.length === 0)
    return (
      <div className="text-center py-8 space-y-1">
        <span className="text-3xl">✅</span>
        <p className="text-sm text-muted-foreground">{t("Nessuna opportunità ferma — ottimo lavoro!")}</p>
      </div>
    );

  return (
    <>
    {canExportClients && (
      <div className="flex justify-end mb-2 max-sm:hidden">
        <ExportCsvButton onClick={handleExport} />
      </div>
    )}
    {/* Telefono: righe (opportunità, contatto · fase, giorni ferma, valore) al posto della tabella a 6 colonne. */}
    <div className="-mx-2 divide-y divide-border sm:hidden">
      {stalled.map((s) => {
        const severity = severityLabel(s.days_stalled, s.stalled_threshold);
        return (
          <RigaMobile
            key={s.opportunity_id}
            to={`/azienda/marketing/opportunita?apri=${s.opportunity_id}`}
            titolo={s.opportunity_name}
            sottotitolo={[s.contact_name, s.stage_name].filter(Boolean).join(" · ")}
            valore={fmt(s.value)}
            stato={<Badge variant={severity.variant} className="text-[10px]">{t("ferma da {days_stalled}gg", { days_stalled: String(s.days_stalled ?? "") })}</Badge>}
          />
        );
      })}
    </div>
    {canEditMarketingOpportunities && (
      <div className="mb-2 flex flex-wrap items-end gap-2 rounded-lg border bg-muted/30 p-3 max-sm:hidden">
        <div className="min-w-[220px] flex-1">
          <label htmlFor="ferme-azione" className="text-xs font-medium text-muted-foreground">{t("Prossima azione")}</label>
          <Input id="ferme-azione" value={azione} onChange={(e) => setAzione(e.target.value)} className="h-9" />
        </div>
        <div>
          <label htmlFor="ferme-entro" className="text-xs font-medium text-muted-foreground">{t("Entro")}</label>
          <Input id="ferme-entro" type="date" value={entro} onChange={(e) => setEntro(e.target.value)} className="h-9 w-[150px]" />
        </div>
        <div>
          <label htmlFor="ferme-chiusura" className="text-xs font-medium text-muted-foreground">{t("Chiusura prevista")}</label>
          <Input id="ferme-chiusura" type="date" value={chiusura} onChange={(e) => setChiusura(e.target.value)} className="h-9 w-[150px]" />
        </div>
        <Button size="sm" className="h-9" disabled={!scelte.size || !azione.trim() || salvo} onClick={applica}>
          {salvo ? t("Salvo…") : scelte.size ? t("Applica a {size}", { size: String(scelte.size ?? "") }) : t("Scegli le trattative")}
        </Button>
      </div>
    )}
    <Table className="max-sm:hidden">
      <TableHeader>
        <TableRow>
          {canEditMarketingOpportunities && (
            <TableHead className="w-8">
              <Checkbox
                aria-label={t("Scegli tutte")}
                checked={stalled.length > 0 && scelte.size === stalled.length}
                onCheckedChange={(v) => setScelte(v ? new Set(stalled.map((x) => x.opportunity_id)) : new Set())}
              />
            </TableHead>
          )}
          <TableHead>{t("Opportunità")}</TableHead>
          <TableHead>{t("Fase")}</TableHead>
          <TableHead>{t("Ferma da")}</TableHead>
          <TableHead>{t("Soglia")}</TableHead>
          <TableHead>{t("Prossima azione")}</TableHead>
          <TableHead className="text-right">{t("Valore")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {stalled.map((s) => {
          const severity = severityLabel(s.days_stalled, s.stalled_threshold);
          const nextAction = severity.label === "Critica" ? "Chiama oggi" : "Riprogramma follow-up";
          return (
            <TableRow
              key={s.opportunity_id}
              className="cursor-pointer hover:bg-muted/50"
              onClick={() => navigate(`/azienda/marketing/opportunita?apri=${s.opportunity_id}`)}
            >
              {canEditMarketingOpportunities && (
                <TableCell onClick={(e) => e.stopPropagation()}>
                  <Checkbox
                    aria-label={t("Scegli {opportunity_name}", { opportunity_name: String(s.opportunity_name ?? "") })}
                    checked={scelte.has(s.opportunity_id)}
                    onCheckedChange={() => alterna(s.opportunity_id)}
                  />
                </TableCell>
              )}
              <TableCell>
                <p className="font-medium text-sm">{s.opportunity_name}</p>
                {s.contact_name && (
                  <p className="text-xs text-muted-foreground">{s.contact_name}</p>
                )}
              </TableCell>
              <TableCell>{s.stage_name}</TableCell>
              <TableCell>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={severity.variant} className="text-xs">{t("{days_stalled}gg", { days_stalled: String(s.days_stalled ?? "") })}</Badge>
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock3 className="h-3 w-3" />
                    {severity.label}
                  </span>
                </div>
              </TableCell>
              <TableCell>{t("{stalled_threshold}gg", { stalled_threshold: String(s.stalled_threshold ?? "") })}</TableCell>
              <TableCell>
                {/* 15/11/2026: quella scritta sulla trattativa, se c'è; altrimenti il suggerimento. */}
                {s.next_action ? (
                  <div className="max-w-[220px]">
                    <p className="truncate text-sm" title={s.next_action}>{s.next_action}</p>
                    {s.next_action_date && (
                      <p className={cn("text-xs", s.next_action_date < format(new Date(), "yyyy-MM-dd") ? "font-medium text-red-600" : "text-muted-foreground")}>{t("entro {valore}", { valore: format(new Date(`${s.next_action_date}T12:00:00`), "d MMM", { locale: dateFnsCampo() }) })}</p>
                    )}
                  </div>
                ) : (
                  <Badge variant={severity.variant} className="text-xs" title={t("Suggerimento: nessuna prossima azione scritta")}>
                    {nextAction}
                  </Badge>
                )}
              </TableCell>
              <TableCell className="text-right">
                {fmt(s.value)}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
    </>
  );
}

// ─── RicalcolaScore ───────────────────────────────────────────────────────────
// 15/11/2026: «Score da configurare» portava qui, ma il ricalcolo stava solo nella Dashboard
// Marketing (scheda Team): gli score restavano a 0 (Demo 2: 297 contatti, nessuno con lo score).

function RicalcolaScore({ companyId }: { companyId: string }) {
  const t = useT();
  const { canEditMarketingContacts } = usePermissions();
  const ricalcola = useRecalculateAllLeadScores(companyId);
  if (!canEditMarketingContacts) return null;
  return (
    <Card>
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm font-medium">{t("Score dei contatti")}</p>
          <p className="text-xs text-muted-foreground">{t("Ricalcola con le regole qui sotto (o quelle di partenza, se non le hai cambiate).")}</p>
        </div>
        <Button
          size="sm"
          className="gap-1.5 shrink-0"
          disabled={ricalcola.isPending}
          onClick={() =>
            ricalcola.mutate(undefined, {
              onSuccess: (r) => toast.success(t("Score ricalcolato per {updated} contatti", { updated: String(r.updated ?? "") })),
              onError: (e) => toast.error(e instanceof Error ? e.message : t("Ricalcolo non riuscito")),
            })
          }
        >
          <RefreshCw className={`h-3.5 w-3.5 ${ricalcola.isPending ? "animate-spin" : ""}`} />
          {ricalcola.isPending ? t("Ricalcolo…") : t("Ricalcola gli score")}
        </Button>
      </CardContent>
    </Card>
  );
}

// ─── RimandoClassificaVenditori ───────────────────────────────────────────────
// Qui c'era un confronto venditori calcolato nel browser con regole sue (la
// terza versione dello stesso numero). La classifica vive in un posto solo,
// Reportistica → Venditori, sulle funzioni del database.

function RimandoClassificaVenditori({ onApri }: { onApri?: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const permissions = usePermissions();
  if (!permissions.canViewMarketingReports) return null;
  return (
    // Telefono: niente rimando descrittivo, la classifica si apre da Reportistica.
    <Card className="max-sm:hidden">
      <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <Users className="h-5 w-5 text-primary mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-medium">{t("Classifica venditori")}</p>
          </div>
        </div>
        <Button size="sm" variant="outline" className="gap-1 shrink-0" onClick={() => (onApri ? onApri() : navigate("/azienda/marketing/reportistica?tab=venditori"))}>
          {t("Apri la classifica")} <ArrowRight className="h-3.5 w-3.5" />
        </Button>
      </CardContent>
    </Card>
  );
}

// ─── ConversionBySourceChart ──────────────────────────────────────────────────

function ConversionBySourceChart({ companyId, dateFrom, dateTo, pipelineId }: { companyId: string; dateFrom: string | null; dateTo: string; pipelineId?: string }) {
  const t = useT();
  const navigate = useNavigate();
  const { data: sources, isLoading, isError, error } = useConversionBySource(companyId, dateFrom, dateTo, pipelineId);

  if (isLoading || isError) {
    return (
      <WidgetState
        loading={isLoading}
        error={isError ? error : null}
        loadingText={t("Analisi fonti lead...")}
        height={200}
      />
    );
  }

  if (!sources || sources.length === 0)
    return (
      <div className="text-center py-8">
        <p className="text-sm text-muted-foreground">{t("Nessun dato fonte lead disponibile.")}</p>
      </div>
    );

  // Sull'asse il nome leggibile (i moduli per nome, non «form_<id>»); il clic
  // filtra con la fonte vera, che è quella scritta sulle opportunità.
  const chartData = sources.slice(0, 8).map((s) => ({
    fonte: s.label.length > 15 ? s.label.slice(0, 15) + "…" : s.label,
    origine: s.source,
    Opportunità: s.total_opportunities,
    "Chiuse vinte": s.won_opportunities,
    "Win rate %": parseFloat(s.win_rate.toFixed(1)),
  }));

  const goSource = (src: string) =>
    navigate(`/azienda/marketing/opportunita?source=${encodeURIComponent(src)}`);

  return (
    <div className="space-y-4">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart
          data={chartData}
          onClick={(e: any) => {
            const origine = e?.activePayload?.[0]?.payload?.origine;
            if (origine) goSource(origine);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
          <XAxis dataKey="fonte" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <Legend />
          <Tooltip
            formatter={(value: number, name: string) =>
              name === "Win rate %"
                ? [`${value.toFixed(1)}%`, name]
                : [value, name]
            }
          />
          <Bar dataKey="Opportunità" fill="hsl(var(--muted-foreground))" opacity={0.5} radius={[2, 2, 0, 0]} style={{ cursor: "pointer" }} />
          <Bar dataKey="Chiuse vinte" fill="hsl(var(--primary))" radius={[2, 2, 0, 0]} style={{ cursor: "pointer" }} />
        </BarChart>
      </ResponsiveContainer>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {sources.slice(0, 4).map((s) => (
          <button
            key={s.source}
            onClick={() => goSource(s.source)}
            className="text-center rounded-md p-2 hover:bg-muted/60 transition"
          >
            <p className="text-xs text-muted-foreground truncate" title={s.label}>{s.label}</p>
            <p className="text-sm font-semibold">
              {fmt(s.total_won_value)}
            </p>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── TopLeadsTable ────────────────────────────────────────────────────────────

function TopLeadsTable({ companyId, limit = 10 }: { companyId: string; limit?: number }) {
  const t = useT();
  const navigate = useNavigate();
  const { data: leads, isLoading, isError, error } = useTopLeads(companyId, limit);
  // Nomi dei lead: CSV solo con «Esporta Clienti».
  const { canExportClients: nativoEsporta } = usePermissions();
  const esporta = useEsportaClientiAuthorization();
  const canExportClients = nativoEsporta && esporta.contatti;

  const handleExport = async () => {
    if (!leads?.length || !canExportClients) return;
    try {
      await registraEsportazioneCrm({
        companyId,
        oggetto: "lead_migliori",
        formato: "csv",
        righe: leads.length,
        filtri: { primi: limit },
      });
    } catch (err) {
      toast.error(messaggioEsportazioneNonRiuscita(err));
      return;
    }
    exportToCSV(
      leads.map((l) => ({
        nome: l.full_name,
        azienda: l.company_name ?? "",
        tier_icp: l.icp_tier ?? "",
        lead_score: String(l.lead_score ?? 0),
        icp_score: String(l.icp_score ?? 0),
        fonte: l.source ?? "",
        citta: l.city ?? "",
        opp_aperte: String(l.open_opportunities_count),
        ultima_attivita: l.last_activity_at ?? "",
      })),
      [
        { key: "nome", label: "Nome" },
        { key: "azienda", label: "Azienda" },
        { key: "tier_icp", label: "Livello ICP" },
        { key: "lead_score", label: "Lead score" },
        { key: "icp_score", label: "ICP score" },
        { key: "fonte", label: "Fonte" },
        { key: "citta", label: "Città" },
        { key: "opp_aperte", label: "Opp. aperte" },
        { key: "ultima_attivita", label: "Ultima attività" },
      ],
      `top-lead-${new Date().toISOString().split("T")[0]}.csv`
    );
  };

  if (isLoading || isError) {
    return (
      <WidgetState
        loading={isLoading}
        error={isError ? error : null}
        loadingText={t("Calcolo lead score...")}
        height={160}
      />
    );
  }

  if (!leads || leads.length === 0)
    return (
      <div className="text-center py-8">
        <p className="text-sm text-muted-foreground">{t("Nessun lead con score disponibile.")}</p>
      </div>
    );

  const tierColor: Record<string, string> = {
    A: "bg-green-100 text-green-800",
    B: "bg-blue-100 text-blue-800",
    C: "bg-yellow-100 text-yellow-800",
    D: "bg-gray-100 text-gray-800",
  };

  return (
    <>
    {canExportClients && (
      <div className="flex justify-end mb-2 max-sm:hidden">
        <ExportCsvButton onClick={handleExport} />
      </div>
    )}
    {/* Telefono: righe (nome, azienda · fonte, score, fascia) al posto della tabella. */}
    <div className="-mx-2 divide-y divide-border sm:hidden">
      {leads.map((lead) => {
        const hasScore = leadHasUsefulScore(lead);
        return (
          <RigaMobile
            key={lead.id}
            to={`/azienda/marketing/contatti/${lead.id}`}
            titolo={lead.full_name}
            sottotitolo={[lead.company_name, lead.source].filter(Boolean).join(" · ")}
            valore={hasScore ? `${lead.lead_score}` : "N/D"}
            stato={lead.icp_tier ? <Badge className={`text-[10px] ${tierColor[lead.icp_tier] ?? ""}`}>{lead.icp_tier}</Badge> : undefined}
          />
        );
      })}
    </div>
    <Table className="max-sm:hidden">
      <TableHeader>
        <TableRow>
          <TableHead>Lead</TableHead>
          <TableHead>{t("Livello ICP")}</TableHead>
          <TableHead>{t("Score")}</TableHead>
          <TableHead>{t("Fonte")}</TableHead>
          <TableHead className="text-right">{t("Opp. aperte")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {leads.map((lead) => {
          const hasScore = leadHasUsefulScore(lead);
          return (
            <TableRow
              key={lead.id}
              className="cursor-pointer hover:bg-muted/50"
              onClick={() => navigate(`/azienda/marketing/contatti/${lead.id}`)}
            >
              <TableCell>
                <p className="font-medium text-sm">{lead.full_name}</p>
                {lead.company_name && (
                  <p className="text-xs text-muted-foreground">{lead.company_name}</p>
                )}
              </TableCell>
              <TableCell>
                {lead.icp_tier ? (
                  <Badge className={tierColor[lead.icp_tier] ?? ""}>
                    {lead.icp_tier}
                  </Badge>
                ) : (
                  "—"
                )}
              </TableCell>
              <TableCell>
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <div className="w-16">
                      <Progress value={hasScore ? lead.lead_score : 0} className="h-2" />
                    </div>
                    <span className="text-sm font-semibold">
                      {hasScore ? lead.lead_score : "N/D"}
                    </span>
                  </div>
                  {!hasScore && (
                    <p className="text-xs text-muted-foreground">{t("Score da configurare")}</p>
                  )}
                </div>
              </TableCell>
              <TableCell>
                {lead.source ?? "—"}
              </TableCell>
              <TableCell className="text-right">
                {lead.open_opportunities_count > 0 ? (
                  <Badge>{lead.open_opportunities_count}</Badge>
                ) : (
                  "0"
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
    </>
  );
}

// ─── SalesOSDashboard (pagina principale) ────────────────────────────────────

/**
 * `incorporata`: la scheda «Oggi» di Reportistica (25/11/2026: Sales OS non è più una
 * pagina a sé). Niente titolo (c'è quello di Reportistica) e la scheda interna sta in
 * «?vista=», perché «?tab=» è la scheda di Reportistica. Senza, è la pagina dell'area
 * superadmin (AdminSalesOS), com'era.
 */
export default function SalesOSDashboard({ incorporata = false }: { incorporata?: boolean } = {}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id ?? null;
  const [searchParams, setSearchParams] = useSearchParams();
  const chiaveScheda = incorporata ? "vista" : "tab";
  const queryTab = searchParams.get(chiaveScheda);
  const activeTab = isSalesOSTab(queryTab) ? queryTab : "pipeline";
  // Con più pipeline i numeri messi insieme non dicono niente: cicli e tassi
  // di lavori diversi. Sta nell'URL come il periodo e la scheda.
  const { data: pipelines = [], isSuccess: pipelineCaricate } = usePipelines();
  const queryPipeline = searchParams.get("pipeline");
  const pipelineId = queryPipeline && /^[0-9a-f-]{36}$/i.test(queryPipeline)
    && (!pipelineCaricate || pipelines.some((p: { id: string }) => p.id === queryPipeline))
    ? queryPipeline
    : undefined;
  const setPipelineId = (value: string) => {
    const nextParams = new URLSearchParams(searchParams);
    if (value === "tutte") nextParams.delete("pipeline");
    else nextParams.set("pipeline", value);
    setSearchParams(nextParams, { replace: true });
  };

  // Il periodo sta nell'URL come la scheda: ricaricando non torna a «30 giorni».
  const aperte = usePipelineOggi(companyId, pipelineId);
  const queryPeriodo = searchParams.get("periodo");
  const period: SalesOSPeriod = PERIOD_OPTIONS.some((o) => o.value === queryPeriodo)
    ? (queryPeriodo as SalesOSPeriod)
    : "30d";
  const setPeriod = (value: SalesOSPeriod) => {
    const nextParams = new URLSearchParams(searchParams);
    if (value === "30d") nextParams.delete("periodo");
    else nextParams.set("periodo", value);
    setSearchParams(nextParams, { replace: true });
  };
  const [topLeadsLimit, setTopLeadsLimit] = useState(10);

  const range = useMemo(() => getPeriodRange(period), [period]);



  // Telefono: tre schede; analisi (grafico) e configurazione del punteggio restano al computer.
  const isMobile = useIsMobile();
  const schedaAttiva = isMobile && (activeTab === "analisi" || activeTab === "config") ? "pipeline" : activeTab;

  const handleTabChange = (value: string) => {
    const nextTab = isSalesOSTab(value) ? value : "pipeline";


    const nextParams = new URLSearchParams(searchParams);
    if (nextTab === "pipeline") {
      nextParams.delete(chiaveScheda);
    } else {
      nextParams.set(chiaveScheda, nextTab);
    }
    setSearchParams(nextParams);
  };

  if (!companyId)
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-2 text-muted-foreground">
        <Target className="h-8 w-8 opacity-40" />
        <span>{t("Seleziona un'azienda per visualizzare Sales OS.")}</span>
      </div>
    );

  return (
    <div className="space-y-6 max-sm:space-y-3">
      {/* Header — titolo e periodo su una riga, senza riquadro, icona né
          sottotitolo: come sul telefono e nelle altre pagine. */}
      <div>
        <div className={cn("flex flex-wrap items-center gap-3 max-sm:flex-nowrap max-sm:gap-2", incorporata ? "justify-end" : "justify-between")}>
          {!incorporata && (
            <div className="flex items-center gap-3">
              <div>
                <h1 className="text-xl font-bold leading-tight tracking-tight text-slate-950 max-sm:text-lg">Sales OS</h1>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
          {pipelines.length > 1 && (
            <div className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/80 px-2 shadow-sm">
              <Target className="h-3.5 w-3.5 text-orange-500" />
              <Select value={pipelineId ?? "tutte"} onValueChange={setPipelineId}>
                <SelectTrigger className="h-7 w-[190px] border-0 bg-transparent px-1 text-xs shadow-none" aria-label={t("Pipeline")}>
                  <SelectValue placeholder={t("Pipeline")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutte">{t("Tutte le pipeline")}</SelectItem>
                  {pipelines.map((p: { id: string; name: string }) => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white/80 px-2 shadow-sm max-sm:h-auto max-sm:rounded-xl max-sm:px-1 max-sm:py-0">
            <Calendar className="h-3.5 w-3.5 text-orange-500 max-sm:hidden" />
            <Select value={period} onValueChange={(v) => setPeriod(v as SalesOSPeriod)}>
              <SelectTrigger className="h-7 w-[180px] border-0 bg-transparent px-1 text-xs shadow-none max-sm:h-9 max-sm:w-[130px] max-sm:px-3 max-sm:text-sm">
                <SelectValue placeholder={t("Periodo")} />
              </SelectTrigger>
              <SelectContent>
                {PERIOD_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          </div>
        </div>
      </div>

      {/* KPI Bar — telefono no: gli stessi numeri stanno nel «comando di oggi» qui sotto. */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-sm:hidden">
        <SalesVelocityCard companyId={companyId} daysBack={range.daysBack} periodLabel={range.label} pipelineId={pipelineId} onAllarga={period === "12m" ? undefined : () => setPeriod("12m")} />
        <QuoteRevenueCard
          companyId={companyId}
          dateFrom={range.dateFrom}
          dateTo={range.dateTo}
          periodLabel={range.label}
          pipelineId={pipelineId}
        />
      </div>

      <PipelineOggi stato={aperte} />
      <SalesFocusPanel
        companyId={companyId}
        daysBack={range.daysBack}
        dateFrom={range.dateFrom}
        dateTo={range.dateTo}
        periodLabel={range.label}
        onOpenStalled={() => handleTabChange("stalled")}
        onOpenConfig={() => handleTabChange("config")}
        pipelineId={pipelineId}
      />

      {/* Tabs principali */}
      <Tabs value={schedaAttiva} onValueChange={handleTabChange}>
        <TabsList className="flex h-auto w-full max-w-full justify-start gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-sm sm:grid sm:max-w-2xl sm:grid-cols-5 max-sm:rounded-xl max-sm:p-1 max-sm:shadow-none">
          <TabsTrigger value="pipeline" className="flex shrink-0 items-center gap-1.5 whitespace-nowrap data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700 max-sm:flex-1 max-sm:justify-center">
            <TrendingUp className="h-3.5 w-3.5" />
            {t("Pipeline")}
          </TabsTrigger>
          <TabsTrigger value="stalled" className="flex shrink-0 items-center gap-1.5 whitespace-nowrap data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700 max-sm:flex-1 max-sm:justify-center">
            <AlertTriangle className="h-3.5 w-3.5" />
            {t("Ferme")}
          </TabsTrigger>
          <TabsTrigger value="team" className="flex shrink-0 items-center gap-1.5 whitespace-nowrap data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700 max-sm:flex-1 max-sm:justify-center">
            <Flame className="h-3.5 w-3.5" />
            Lead
          </TabsTrigger>
          <TabsTrigger value="analisi" className="flex shrink-0 items-center gap-1.5 whitespace-nowrap data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700 max-sm:hidden">
            <Zap className="h-3.5 w-3.5" />
            {t("Analisi")}
          </TabsTrigger>
          <TabsTrigger value="config" className="flex shrink-0 items-center gap-1.5 whitespace-nowrap data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700 max-sm:hidden">
            <Settings2 className="h-3.5 w-3.5" />
            {t("Config")}
          </TabsTrigger>
        </TabsList>

        {/* TAB: Pipeline & Forecast */}
        <TabsContent value="pipeline" className="space-y-4 mt-4 max-sm:mt-3">
          {/* Deal Health Overview */}
          <DealHealthOverview companyId={companyId} pipelineId={pipelineId} />

          {/* Telefono: i due grafici restano al computer. */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-sm:hidden">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <Target className="h-4 w-4 text-primary" />
                  {t("Pipeline Pesata per Stage")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <WeightedPipelineChart companyId={companyId} pipelineId={pipelineId} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-green-500" />
                  {t("Forecast: questo mese e i due successivi")}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <SalesForecastChart companyId={companyId} pipelineId={pipelineId} />
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB: Opportunità ferme */}
        <TabsContent value="stalled" className="mt-4 max-sm:mt-3">
          {/* Telefono: elenco a filo pagina, senza riquadro. */}
          <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
            <CardHeader className="max-sm:px-0 max-sm:pb-1 max-sm:pt-0">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-destructive max-sm:hidden" />
                {t("Opportunità ferme")}
              </CardTitle>
            </CardHeader>
            <CardContent className="max-sm:p-0">
              <StalledOpportunitiesPanel companyId={companyId} pipelineId={pipelineId} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB: Lead (il valore resta «team» per i link salvati) */}
        <TabsContent value="team" className="space-y-4 mt-4 max-sm:mt-3">
          <RimandoClassificaVenditori
            onApri={incorporata ? () => {
              // Stessa pagina: si cambia scheda, la pipeline scelta resta.
              const nextParams = new URLSearchParams();
              nextParams.set("tab", "venditori");
              if (pipelineId) nextParams.set("pipeline", pipelineId);
              setSearchParams(nextParams);
            } : undefined}
          />
          <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
            <CardHeader className="flex flex-row items-center justify-between space-y-0 max-sm:px-0 max-sm:pb-1 max-sm:pt-0">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <Target className="h-4 w-4 text-primary max-sm:hidden" />
                {t("Top Lead per Score")}
              </CardTitle>
              <Select value={String(topLeadsLimit)} onValueChange={(v) => setTopLeadsLimit(Number(v))}>
                <SelectTrigger className="w-[110px] h-8 text-xs">
                  <SelectValue placeholder={t("Top 10")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10">{t("Top 10")}</SelectItem>
                  <SelectItem value="25">{t("Top 25")}</SelectItem>
                  <SelectItem value="50">{t("Top 50")}</SelectItem>
                  <SelectItem value="100">{t("Top 100")}</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent className="max-sm:p-0">
              <TopLeadsTable companyId={companyId} limit={topLeadsLimit} />
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB: Config Lead Scoring (Sprint 4) */}
        <TabsContent value="config" className="mt-4 space-y-3">
          <RicalcolaScore companyId={companyId} />
          <LeadScoringConfigForm companyId={companyId} />
        </TabsContent>

        {/* TAB: Analisi conversione */}
        <TabsContent value="analisi" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-medium">
                {t("Conversione per Fonte Lead")}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ConversionBySourceChart companyId={companyId} dateFrom={range.dateFrom} dateTo={range.dateTo} pipelineId={pipelineId} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function usePrevisioneReport(companyId:string,pipelineId?:string){
  const aperte=usePipelineOggi(companyId,pipelineId);
  const base=useSalesForecast(aperte.enabled ? null : companyId,3,pipelineId);
  const scadute=aperte.dati?.gruppi["Chiusura scaduta"]??[];
  if(!aperte.enabled) return {data:base.data,isLoading:base.isLoading,isError:base.isError,error:base.error,scadute:null,soloAggregato:true};
  return {
    data:aperte.dati ? previsioneMensile(aperte.dati.tutte,new Date()) : undefined,
    isLoading:!aperte.dati && !aperte.error,isError:aperte.error,
    error:aperte.error ? new Error("Previsione non disponibile") : null,
    scadute:{n:scadute.length,valore:scadute.some(r=>r.value_visible===false) ? null : scadute.reduce((s,r)=>s+r.value,0)},
    soloAggregato:false
  };
}
