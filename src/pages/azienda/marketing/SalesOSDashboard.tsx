import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { previsioneMensile } from "@/lib/reporting/commercialPerformanceReport";
import { PipelineOggi, usePipelineOggi } from "@/components/reporting/PipelineOggi";
import { useEffect, useState, useMemo } from "react";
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
import { Attesa, AvvisoDati, BarreConfronto, DaGuardare, DatoNonLetto, NumeroChiave, Pannello, Vuoto, type RigaDaGuardare } from "@/components/dashboard/PezziCruscotti";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { CosaConta, SceltaPeriodoReport, TABELLA_REPORT } from "@/components/reporting/PezziReport";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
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
import { AlertTriangle, ArrowRight, Clock3, Download, FileSignature, Gauge, Handshake, ListChecks, Megaphone, Percent, Receipt, Target, TrendingUp, Users, Zap } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useAreaNavigate, usePercorsoArea } from "@/hooks/useAreaNavigate";
import { COLORI_GRAFICO, StatGrafico, TESTO_ASSE, TooltipScheda, defsGrafico, euroAsse, testoLegenda } from "@/components/charts/grafici/comune";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { DealHealthOverview } from "@/components/opportunities/DealHealthOverview";
import { exportToCSV } from "@/lib/csvExport";
import { messaggioEsportazioneNonRiuscita, registraEsportazioneCrm } from "@/lib/export/esportazioniCrm";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { LeadScoringConfigForm } from "@/components/marketing/LeadScoringConfigForm";
import { RefreshCw, Settings2 } from "lucide-react";
import { getPeriodRange, PERIOD_OPTIONS, type PeriodRange, type SalesOSPeriod } from "@/lib/salesOSPeriod";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import { ComandiPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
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
  gravita: RigaDaGuardare["gravita"];
  title: string;
  /** Frase coi segnaposto: i valori si mettono dopo la traduzione. */
  detail: string;
  valori?: Record<string, string | number>;
  target: SalesOSCommandTarget;
};

function leadHasUsefulScore(lead?: { lead_score?: number | null } | null) {
  const score = Number(lead?.lead_score ?? 0);
  return Number.isFinite(score) && score > 0;
}

function isSalesOSTab(value: string | null): value is SalesOSTab {
  return SALES_OS_TABS.includes(value as SalesOSTab);
}

/** Cosa fare, dal più urgente. Un numero che manca (`null`) non diventa un'azione né un «tutto a posto». */
export function buildSalesOSCommandActions({ azioniScadute, staleCount, criticalStalledCount, topLeadName, topLeadScore, hasUsefulLeadScore, weightedForecast, activeQuotesValue, activeQuotesCount }: {
  /** Trattative aperte con la prossima azione già passata. */
  azioniScadute: number | null;
  staleCount: number | null;
  criticalStalledCount: number;
  topLeadName?: string | null;
  topLeadScore: number;
  /** `null` = i contatti non sono arrivati. */
  hasUsefulLeadScore: boolean | null;
  weightedForecast: number | null;
  activeQuotesValue: number | null;
  activeQuotesCount: number;
}): SalesOSCommandAction[] {
  const actions: SalesOSCommandAction[] = [];
  if (azioniScadute) actions.push({
    key: "azioni-scadute", gravita: "urgente", target: "pipeline", title: "Fai le azioni scadute",
    detail: azioniScadute === 1 ? "1 trattativa con un'azione già passata" : "{n} trattative con un'azione già passata", valori: { n: azioniScadute },
  });
  if (staleCount) actions.push({
    key: "stalled", gravita: criticalStalledCount > 0 ? "urgente" : "attenzione", target: "stalled", title: "Riprendi le trattative ferme",
    detail: criticalStalledCount > 0 ? "{n} ferme, {critiche} da più del doppio del previsto" : "{n} ferme oltre il tempo previsto", valori: { n: staleCount, critiche: criticalStalledCount },
  });
  if (activeQuotesCount > 0) actions.push({
    key: "quotes", gravita: "attenzione", target: "quotes", title: "Richiama chi ha un preventivo in mano",
    detail: "{n} preventivi inviati, per {importo}", valori: { n: activeQuotesCount, importo: fmt(activeQuotesValue) },
  });
  if (hasUsefulLeadScore) actions.push({
    key: "lead", gravita: "informativa", target: "lead", title: "Senti il contatto migliore",
    detail: "{nome}, punteggio {punteggio}", valori: { nome: topLeadName ?? "—", punteggio: topLeadScore },
  });
  if (weightedForecast === 0) actions.push({
    key: "forecast", gravita: "informativa", target: "pipeline", title: "Completa le trattative",
    detail: "La previsione dei prossimi 3 mesi è vuota: mancano il valore o la data di chiusura",
  });
  if (hasUsefulLeadScore === false) actions.push({
    key: "lead-scoring", gravita: "informativa", target: "config", title: "Punteggio dei contatti da impostare",
    detail: "Nessun contatto ha ancora un punteggio",
  });
  return actions;
}

/** Attesa, lettura fallita e vuoto: tre cose diverse. */
function Stato({ loading, error, vuoto }: { loading?: boolean; error?: boolean; vuoto?: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  if (loading) return <Attesa righe={4} />;
  if (error) return <DatoNonLetto testo={t("Dati non arrivati: non vuol dire che sono zero.")} onRiprova={() => void queryClient.invalidateQueries({ queryKey: salesOSKeys.all })} />;
  return <Vuoto>{vuoto}</Vuoto>;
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

// ─── La sintesi: cinque numeri, cosa fare, le trattative aperte ──────────────

function SalesFocusPanel({ companyId, range, pipelineId, aperte, conPunteggio, urlScheda, onAllarga }: {
  companyId: string;
  range: PeriodRange;
  pipelineId?: string;
  aperte: ReturnType<typeof usePipelineOggi>;
  /** Al telefono il punteggio non si imposta: la voce non c'è. */
  conPunteggio: boolean;
  /** L'indirizzo di una scheda di questa pagina. */
  urlScheda: (scheda: SalesOSTab) => string;
  /** Senza vendite nel periodo si può guardare un anno. */
  onAllarga?: () => void;
}) {
  const t = useT();
  const percorso = usePercorsoArea();
  const queryClient = useQueryClient();
  const { data: velocity, isLoading: attesaVelocity, isError: erroreVelocity } = useSalesVelocity(companyId, range.daysBack, pipelineId);
  const { data: stalled, isLoading: attesaFerme, isError: erroreFerme } = useStalledOpportunities(companyId, pipelineId);
  const { data: leads, isError: erroreLead } = useTopLeads(companyId, 1);
  const { data: forecast, isError: erroreForecast } = usePrevisioneReport(companyId, pipelineId);
  const { data: preventivi, isLoading: attesaPreventivi, isError: errorePreventivi } = useQuoteRevenue(companyId, range.dateFrom, range.dateTo, pipelineId);
  const lentaVelocity = useSlowQueryFallback(attesaVelocity), lentiPreventivi = useSlowQueryFallback(attesaPreventivi);
  const qualcosaNonArrivato = erroreVelocity || erroreFerme || erroreLead || erroreForecast || errorePreventivi;

  const nextLead = leads?.[0];
  const actions = buildSalesOSCommandActions({
    azioniScadute: aperte.dati?.gruppi["Azioni scadute"].length ?? null,
    staleCount: stalled?.length ?? null,
    criticalStalledCount: (stalled ?? []).filter((o) => o.days_stalled >= o.stalled_threshold * 2).length,
    topLeadName: nextLead?.full_name,
    topLeadScore: Number(nextLead?.lead_score ?? 0),
    hasUsefulLeadScore: leads ? leadHasUsefulScore(nextLead) : null,
    weightedForecast: !forecast || forecast.some((f) => f.weighted_revenue == null) ? null : forecast.reduce((somma, f) => somma + f.weighted_revenue, 0),
    activeQuotesValue: preventivi?.active_quotes_value ?? null,
    activeQuotesCount: preventivi?.active_quotes_count ?? 0,
  }).filter((a) => conPunteggio || a.target !== "config");
  const url: Record<SalesOSCommandTarget, string> = {
    stalled: urlScheda("stalled"),
    config: urlScheda("config"),
    lead: percorso(nextLead ? `/azienda/marketing/contatti/${nextLead.id}` : "/azienda/marketing/contatti"),
    quotes: percorso("/azienda/marketing/preventivi?stato=in_corso"),
    pipeline: percorso("/azienda/marketing/opportunita?status=open"),
  };

  const attesaV = attesaVelocity && !lentaVelocity, attesaP = attesaPreventivi && !lentiPreventivi;
  const periodo = t(range.label).toLowerCase();
  return (
    <>
      {qualcosaNonArrivato && (
        <AvvisoDati onRiprova={() => void queryClient.invalidateQueries({ queryKey: salesOSKeys.all })}>
          {t("Dati non arrivati: i numeri con «—» non sono zeri.")}
        </AvvisoDati>
      )}
      <FasciaNumeri label={t("Vendite di oggi")}>
        <NumeroChiave icona={FileSignature} tinta={TINTA_DI.acquisito} nome={t("Ricavo firmato")} attesa={attesaP}
          valore={fmt(preventivi?.actual_revenue)} nota={preventivi && <>{t("{n} preventivi", { n: preventivi.signed_quotes_count ?? 0 })} · {periodo}</>} />
        <NumeroChiave icona={Receipt} tinta={TINTA_DI.contratti} nome={t("Preventivi aperti")} attesa={attesaP}
          valore={fmt(preventivi?.active_quotes_value)} nota={preventivi && t("{n} inviati, da chiudere", { n: preventivi.active_quotes_count ?? 0 })}
          to={percorso("/azienda/marketing/preventivi?stato=in_corso")} />
        <NumeroChiave icona={Handshake} tinta={TINTA_DI.opportunita} nome={t("Trattative aperte")} attesa={attesaV}
          valore={velocity ? String(velocity.open_opportunities) : "—"} nota={t("in tutte le fasi")} to={percorso("/azienda/marketing/opportunita?status=open")} />
        <NumeroChiave icona={Percent} tinta={TINTA_DI.appuntamenti} nome={t("Vinte su chiuse")} attesa={attesaV}
          valore={pct(velocity?.win_rate)} nota={velocity?.avg_deal_size ? t("importo medio {importo}", { importo: fmt(velocity.avg_deal_size) }) : periodo} />
        <NumeroChiave icona={Zap} tinta={TINTA_DI.lavori} nome={t("Ritmo di vendita")} attesa={attesaV}
          valore={velocity?.sales_velocity == null ? "—" : t("{importo} al giorno", { importo: fmt(velocity.sales_velocity) })}
          nota={!velocity ? undefined : velocity.sales_velocity != null ? t("una vendita in {n} giorni", { n: velocity.avg_cycle_days?.toLocaleString(intlCampo()) ?? "—" }) : onAllarga ? t("guarda gli ultimi 12 mesi") : t("nessuna vendita chiusa")}
          onClick={velocity && velocity.sales_velocity == null ? onAllarga : undefined} />
      </FasciaNumeri>
      <CosaConta voci={["firmato"]} />
      <div className="grid items-start gap-4 lg:grid-cols-2 max-sm:gap-3">
        <Pannello icona={ListChecks} titolo={t("Cosa fare adesso")} tinta="oro">
          {actions.length === 0 && qualcosaNonArrivato
            ? <Stato error />
            : <DaGuardare attesa={attesaFerme || (aperte.enabled && !aperte.dati && !aperte.error)}
                voci={actions.map((a) => ({ id: a.key, gravita: a.gravita, titolo: t(a.title), dettaglio: t(a.detail, a.valori), url: url[a.target] }))} />}
        </Pannello>
        <PipelineOggi stato={aperte} />
      </div>
    </>
  );
}

// ─── WeightedPipelineChart ────────────────────────────────────────────────────

function WeightedPipelineChart({ companyId, pipelineId }: { companyId: string; pipelineId?: string }) {
  const t = useT();
  const { data: stages, isLoading, isError } = useWeightedPipeline(companyId, pipelineId);
  const navigate = useAreaNavigate();
  const fermo = usePreferisceMenoMovimento();

  if (isLoading || isError || !stages?.length) return <Stato loading={isLoading} error={isError} vuoto={t("Nessuna trattativa aperta.")} />;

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
      <FasciaNumeri>
        <StatGrafico etichetta={t("Valore totale")} valore={fmt(stages.some(s=>s.total_value==null)?null:stages.reduce((a,s)=>a+s.total_value,0))} nota={t("trattative aperte")} />
        <StatGrafico etichetta={t("Valore pesato")} valore={fmt(stages.some(s=>s.weighted_value==null)?null:stages.reduce((a,s)=>a+s.weighted_value,0))} nota={t("per la probabilità")} />
        <StatGrafico etichetta={t("Trattative")} valore={String(stages.reduce((a, s) => a + s.opportunity_count, 0))} nota={t("in {n} fasi", { n: stages.length })} />
      </FasciaNumeri>
    </div>
  );
}

// ─── SalesForecastChart ───────────────────────────────────────────────────────

function SalesForecastChart({ companyId, pipelineId }: { companyId: string; pipelineId?: string }) {
  const tr = useT();
  const { data: forecast, isLoading, isError, scadute, soloAggregato } = usePrevisioneReport(companyId,pipelineId);
  const fermo = usePreferisceMenoMovimento();
  const navigate = useAreaNavigate();

  if (isLoading || isError || !forecast?.length) return <Stato loading={isLoading} error={isError} vuoto={tr("Nessuna trattativa con la data di chiusura.")} />;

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
      <FasciaNumeri>
        <StatGrafico etichetta={tr("Pesato 3 mesi")} valore={chartData.some(r=>r.Pesato==null) ? "—" : fmt(chartData.reduce((a, r) => a + (r.Pesato??0), 0))} nota={tr("atteso × probabilità")} />
        <StatGrafico etichetta={tr("Atteso 3 mesi")} valore={chartData.some(r=>r.Atteso==null) ? "—" : fmt(chartData.reduce((a, r) => a + (r.Atteso??0), 0))} nota={tr("se chiudessero tutte")} />
        <StatGrafico etichetta={tr("Trattative")} valore={String(chartData.reduce((a, r) => a + r["N° opp"], 0))} nota={tr("con data di chiusura")} />
      </FasciaNumeri>
      {soloAggregato && <p className="text-xs">{tr("Previsione aggregata aziendale. Può includere chiusure scadute nel mese corrente.")}</p>}
      {!!scadute?.n && (
        <button
          type="button"
          onClick={() => navigate("/azienda/marketing/opportunita?status=open")}
          className="w-full rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-left text-xs text-orange-900 hover:bg-orange-100 dark:border-orange-500/30 dark:bg-orange-500/10 dark:text-orange-200"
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
  const { data: stalled, isLoading, isError } = useStalledOpportunities(companyId, pipelineId);
  const percorso = usePercorsoArea();
  const navigate = useAreaNavigate();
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
        { key: "opportunita", label: "Trattativa" },
        { key: "contatto", label: "Contatto" },
        { key: "stage", label: "Fase" },
        { key: "giorni_ferma", label: "Ferma da (giorni)" },
        { key: "threshold", label: "Tempo previsto (giorni)" },
        { key: "valore", label: "Valore (€)" },
      ],
      `opportunita-ferme-${new Date().toISOString().split("T")[0]}.csv`
    );
  };

  if (isLoading || isError || !stalled?.length) return <Stato loading={isLoading} error={isError} vuoto={t("Nessuna trattativa ferma.")} />;

  return (
    <>
    {canExportClients && (
      <div className="flex justify-end mb-2 max-sm:hidden">
        <ExportCsvButton onClick={handleExport} />
      </div>
    )}
    {/* Telefono: righe (opportunità, contatto · fase, giorni ferma, valore) al posto della tabella a 6 colonne. */}
    <div className="-mx-2 elenco-telefono divide-y divide-border sm:hidden">
      {stalled.map((s) => {
        const severity = severityLabel(s.days_stalled, s.stalled_threshold);
        return (
          <RigaMobile
            key={s.opportunity_id}
            to={percorso(`/azienda/marketing/opportunita?apri=${s.opportunity_id}`)}
            titolo={s.opportunity_name}
            sottotitolo={[s.contact_name, s.stage_name].filter(Boolean).join(" · ")}
            valore={fmt(s.value)}
            stato={<Badge variant={severity.variant} className="text-[10px]">{t("ferma da {n} giorni", { n: s.days_stalled })}</Badge>}
          />
        );
      })}
    </div>
    {canEditMarketingOpportunities && (
      <div className="mb-2 flex flex-wrap items-end gap-2 border-b pb-3 max-sm:hidden">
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
    <div className={`${TABELLA_REPORT} max-sm:hidden`}><Table>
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
          <TableHead>{t("Trattativa")}</TableHead>
          <TableHead>{t("Fase")}</TableHead>
          <TableHead>{t("Ferma da")}</TableHead>
          <TableHead>{t("Tempo previsto")}</TableHead>
          <TableHead>{t("Prossima azione")}</TableHead>
          <TableHead className="text-right">{t("Valore")}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {stalled.map((s) => {
          const severity = severityLabel(s.days_stalled, s.stalled_threshold);
          const nextAction = severity.label === "Critica" ? "Chiama oggi" : "Fissa un ricontatto";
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
                  <Badge variant={severity.variant} className="text-xs">{t("{n} giorni", { n: s.days_stalled })}</Badge>
                  <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                    <Clock3 className="h-3 w-3" />
                    {t(severity.label)}
                  </span>
                </div>
              </TableCell>
              <TableCell>{t("{n} giorni", { n: s.stalled_threshold })}</TableCell>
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
                    {t(nextAction)}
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
    </Table></div>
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
    <Pannello icona={Target} titolo={t("Punteggio dei contatti")} nota={t("si ricalcola con le regole qui sotto")} azione={(
      <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} disabled={ricalcola.isPending}
        onClick={() => ricalcola.mutate(undefined, {
          onSuccess: (r) => toast.success(t("Punteggio ricalcolato per {updated} contatti", { updated: String(r.updated ?? "") })),
          onError: (e) => toast.error(e instanceof Error ? e.message : t("Ricalcolo non riuscito")),
        })}>
        <RefreshCw className={ricalcola.isPending ? "animate-spin" : undefined} />{ricalcola.isPending ? t("Ricalcolo…") : t("Ricalcola")}
      </Button>
    )}>{null}</Pannello>
  );
}

// ─── RimandoClassificaVenditori ───────────────────────────────────────────────
// Qui c'era un confronto venditori calcolato nel browser con regole sue (la
// terza versione dello stesso numero). La classifica vive in un posto solo,
// Reportistica → Venditori, sulle funzioni del database.

function RimandoClassificaVenditori({ onApri }: { onApri?: () => void }) {
  const t = useT();
  const navigate = useAreaNavigate();
  const permissions = usePermissions();
  if (!permissions.canViewMarketingReports) return null;
  return (
    <Button size="sm" variant="outline" className="h-8 text-xs max-sm:hidden" onClick={() => (onApri ? onApri() : navigate("/azienda/marketing/reportistica?tab=venditori"))}>
      {t("Classifica venditori")} <ArrowRight className="h-3.5 w-3.5" />
    </Button>
  );
}

// ─── ConversionBySourceChart ──────────────────────────────────────────────────

function ConversionBySourceChart({ companyId, dateFrom, dateTo, pipelineId }: { companyId: string; dateFrom: string | null; dateTo: string; pipelineId?: string }) {
  const t = useT();
  const percorso = usePercorsoArea();
  const { data: sources, isLoading, isError } = useConversionBySource(companyId, dateFrom, dateTo, pipelineId);
  if (isLoading || isError || !sources?.length) return <Stato loading={isLoading} error={isError} vuoto={t("Nessuna trattativa nata nel periodo.")} />;
  // Il nome è quello leggibile (i moduli per nome, non «form_<id>»); il link filtra con la fonte vera, scritta sulle trattative.
  const goSource = (origine: string) => percorso(`/azienda/marketing/opportunita?source=${encodeURIComponent(origine)}`);
  return (
    <BarreConfronto righe={sources.slice(0, 10).map(({ source: origine, ...s }) => ({
      id: origine, nome: s.label, valore: s.total_opportunities, testo: String(s.total_opportunities), to: goSource(origine),
      nota: s.won_opportunities ? t("{n} vinte ({percentuale}) · {importo}", { n: s.won_opportunities, percentuale: pct(s.win_rate), importo: fmt(s.total_won_value) }) : t("nessuna vinta"),
    }))} />
  );
}

// ─── TopLeadsTable ────────────────────────────────────────────────────────────

function TopLeadsTable({ companyId, limit = 10 }: { companyId: string; limit?: number }) {
  const t = useT();
  const percorso = usePercorsoArea();
  const navigate = useAreaNavigate();
  const { data: leads, isLoading, isError } = useTopLeads(companyId, limit);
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
        { key: "tier_icp", label: "Fascia" },
        { key: "lead_score", label: "Punteggio" },
        { key: "icp_score", label: "Somiglianza al cliente ideale" },
        { key: "fonte", label: "Fonte" },
        { key: "citta", label: "Città" },
        { key: "opp_aperte", label: "Trattative aperte" },
        { key: "ultima_attivita", label: "Ultima attività" },
      ],
      `top-lead-${new Date().toISOString().split("T")[0]}.csv`
    );
  };

  // Con tutti i punteggi a zero la «classifica» sarebbe un elenco a caso.
  if (isLoading || isError || !leads?.some(leadHasUsefulScore)) return <Stato loading={isLoading} error={isError} vuoto={t("Nessun contatto ha ancora un punteggio.")} />;

  const tierColor: Record<string, string> = {
    A: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300",
    B: "bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300",
    C: "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300",
    D: "bg-muted text-muted-foreground",
  };

  return (
    <>
    {canExportClients && (
      <div className="flex justify-end mb-2 max-sm:hidden">
        <ExportCsvButton onClick={handleExport} />
      </div>
    )}
    {/* Telefono: righe (nome, azienda · fonte, score, fascia) al posto della tabella. */}
    <div className="-mx-2 elenco-telefono divide-y divide-border sm:hidden">
      {leads.map((lead) => {
        const hasScore = leadHasUsefulScore(lead);
        return (
          <RigaMobile
            key={lead.id}
            to={percorso(`/azienda/marketing/contatti/${lead.id}`)}
            titolo={lead.full_name}
            sottotitolo={[lead.company_name, lead.source].filter(Boolean).join(" · ")}
            valore={hasScore ? `${lead.lead_score}` : "—"}
            stato={lead.icp_tier ? <Badge className={`text-[10px] ${tierColor[lead.icp_tier] ?? ""}`}>{lead.icp_tier}</Badge> : undefined}
          />
        );
      })}
    </div>
    <div className={`${TABELLA_REPORT} max-sm:hidden`}><Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("Contatto")}</TableHead>
          <TableHead>{t("Fascia")}</TableHead>
          <TableHead>{t("Punteggio")}</TableHead>
          <TableHead>{t("Fonte")}</TableHead>
          <TableHead className="text-right">{t("Trattative aperte")}</TableHead>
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
                      {hasScore ? lead.lead_score : "—"}
                    </span>
                  </div>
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
    </Table></div>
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

  const parametriScheda = (scheda: SalesOSTab) => {
    const nextParams = new URLSearchParams(searchParams);
    if (scheda === "pipeline") nextParams.delete(chiaveScheda);
    else nextParams.set(chiaveScheda, scheda);
    return nextParams;
  };
  const urlScheda = (scheda: SalesOSTab) => `?${parametriScheda(scheda)}`;
  const handleTabChange = (value: string) => setSearchParams(parametriScheda(isSalesOSTab(value) ? value : "pipeline"));

  if (!companyId)
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-2 text-muted-foreground">
        <Target className="h-8 w-8 opacity-40" />
        <span>{t("Seleziona un'azienda per visualizzare Sales OS.")}</span>
      </div>
    );

  const [anno, mese, giorno] = range.dateFrom.split("-").map(Number);
  const selettori = (
    <>
      {pipelines.length > 1 && (
        <Select value={pipelineId ?? "tutte"} onValueChange={setPipelineId}>
          <SelectTrigger className="h-8 w-auto max-w-52 gap-1.5 text-xs" aria-label={t("Pipeline")}><SelectValue /></SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="tutte">{t("Tutte le pipeline")}</SelectItem>
            {pipelines.map((p: { id: string; name: string }) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
          </SelectContent>
        </Select>
      )}
      <SceltaPeriodoReport voci={PERIOD_OPTIONS.map((o) => ({ id: o.value, nome: o.label }))} scelta={period} da={new Date(anno, mese - 1, giorno)} a={new Date()} onScegli={setPeriod} />
    </>
  );

  const sintesi = (
    <SalesFocusPanel
      companyId={companyId}
      range={range}
      pipelineId={pipelineId}
      aperte={aperte}
      conPunteggio={!isMobile}
      urlScheda={urlScheda}
      onAllarga={period === "12m" ? undefined : () => setPeriod("12m")}
    />
  );

  const pannelli = (
    <>
      <TabsContent value="pipeline" className="mt-4 space-y-4 max-sm:mt-3">
        <DealHealthOverview companyId={companyId} pipelineId={pipelineId} />
        {/* Telefono: i due grafici restano al computer. */}
        <div className="grid items-start gap-4 lg:grid-cols-2 max-sm:hidden">
          <Pannello icona={Target} titolo={t("Valore per fase")} nota={t("in chiaro il totale, pieno quanto ci si aspetta")}>
            <WeightedPipelineChart companyId={companyId} pipelineId={pipelineId} />
          </Pannello>
          <Pannello icona={TrendingUp} titolo={t("Previsione")} nota={t("questo mese e i due successivi")} tinta="acqua">
            <SalesForecastChart companyId={companyId} pipelineId={pipelineId} />
          </Pannello>
        </div>
      </TabsContent>
      <TabsContent value="stalled" className="mt-4 max-sm:mt-3">
        <Pannello icona={AlertTriangle} titolo={t("Trattative ferme")} nota={t("oltre il tempo previsto per la fase")} tinta="arancio">
          <StalledOpportunitiesPanel companyId={companyId} pipelineId={pipelineId} />
        </Pannello>
      </TabsContent>
      {/* Il valore resta «team» per i link salvati. */}
      <TabsContent value="team" className="mt-4 max-sm:mt-3">
        <Pannello icona={Users} titolo={t("Contatti migliori")} nota={t("per punteggio")} azione={(
          <div className="flex gap-2">
            <RimandoClassificaVenditori
              onApri={incorporata ? () => {
                // Stessa pagina: si cambia scheda, la pipeline scelta resta.
                const nextParams = new URLSearchParams();
                nextParams.set("tab", "venditori");
                if (pipelineId) nextParams.set("pipeline", pipelineId);
                setSearchParams(nextParams);
              } : undefined}
            />
            <Select value={String(topLeadsLimit)} onValueChange={(v) => setTopLeadsLimit(Number(v))}>
              <SelectTrigger className="h-8 w-auto gap-1.5 text-xs" aria-label={t("Quanti contatti")}><SelectValue /></SelectTrigger>
              <SelectContent align="end">
                {[10, 25, 50, 100].map((n) => <SelectItem key={n} value={String(n)}>{t("Primi {n}", { n })}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}>
          <TopLeadsTable companyId={companyId} limit={topLeadsLimit} />
        </Pannello>
      </TabsContent>
      <TabsContent value="config" className="mt-4 space-y-4">
        <RicalcolaScore companyId={companyId} />
        <LeadScoringConfigForm companyId={companyId} />
      </TabsContent>
      <TabsContent value="analisi" className="mt-4">
        <Pannello icona={Megaphone} titolo={t("Trattative per fonte")} nota={t(range.label).toLowerCase()} tinta="cielo">
          <ConversionBySourceChart companyId={companyId} dateFrom={range.dateFrom} dateTo={range.dateTo} pipelineId={pipelineId} />
        </Pannello>
      </TabsContent>
    </>
  );

  // La pagina del superadmin: cornice comune, schede in testata; la sintesi sta nella prima, quella che si apre.
  if (!incorporata) return (
    <PaginaAzienda titolo="Sales OS" icona={Gauge} azioni={selettori}
      schede={{
        label: "Sales OS", scelta: schedaAttiva, onCambia: handleTabChange,
        voci: [
          { id: "pipeline", label: t("Trattative"), icon: TrendingUp },
          { id: "stalled", label: t("Ferme"), icon: AlertTriangle },
          { id: "team", label: t("Contatti"), icon: Users },
          ...(isMobile ? [] : [
            { id: "analisi", label: t("Fonti"), icon: Megaphone },
            { id: "config", label: t("Punteggio"), icon: Settings2 },
          ]),
        ],
      }}>
      {schedaAttiva === "pipeline" && sintesi}
      {pannelli}
    </PaginaAzienda>
  );

  return (
    <div className="space-y-4 max-sm:space-y-3">
      <ComandiPagina filtri={selettori} />
      {sintesi}
      <Tabs value={schedaAttiva} onValueChange={handleTabChange}>
        <TabsList className="max-w-full justify-start overflow-x-auto max-sm:w-full">
          <TabsTrigger value="pipeline" className="max-sm:flex-1">{t("Trattative")}</TabsTrigger>
          <TabsTrigger value="stalled" className="max-sm:flex-1">{t("Ferme")}</TabsTrigger>
          <TabsTrigger value="team" className="max-sm:flex-1">{t("Contatti")}</TabsTrigger>
          <TabsTrigger value="analisi" className="max-sm:hidden">{t("Fonti")}</TabsTrigger>
          <TabsTrigger value="config" className="max-sm:hidden">{t("Punteggio")}</TabsTrigger>
        </TabsList>
        {pannelli}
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
