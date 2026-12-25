/**
 * «CRM e vendite» (rifatta il 25/12/2026 con lo schema dei cruscotti): i numeri del periodo col confronto, cosa fare,
 * il percorso e le fonti, l'andamento, poi gli approfondimenti che si aprono quando servono.
 */
import { CASI_MINIMI } from "@/lib/reporting/definizioniReport";
import { lazy, Suspense, useId, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { differenceInCalendarDays, endOfDay, startOfDay, subDays, subYears } from "date-fns";
import { BarChart3, Calculator, ChevronRight, CircleDollarSign, FileClock, FileSignature, Filter, LineChart, Megaphone, Target, TrendingUp, Trophy, Users } from "lucide-react";
import { Area, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip as RechartsTooltip, XAxis, YAxis } from "recharts";
import { COLORI_GRAFICO, TESTO_ASSE, TooltipScheda, defsGrafico, euroAsse, idSvg } from "@/components/charts/grafici/comune";
import { Attesa, AvvisoDati, BarreConfronto, DaGuardare, NumeroChiave, Pannello, Vuoto, type RigaDaGuardare } from "@/components/dashboard/PezziCruscotti";
import { AdsSalesReportPanel } from "@/components/reporting/ads-sales/AdsSalesReportPanel";
import { CosaConta, Approfondimenti, Approfondimento, TABELLA_REPORT, importoReport, numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useAdsSalesReport } from "@/hooks/useAdsSalesReport";
import { useAreaNavigate } from "@/hooks/useAreaNavigate";
import { useCommercialPerformanceReport } from "@/hooks/useCommercialPerformanceReport";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { useCompanyStaff } from "@/hooks/useOpportunitiesData";
import { usePermissions } from "@/hooks/usePermissions";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI, coloreTinta } from "@/lib/cruscotto/tinte";
import {
  buildFunnelConversion, buildPipelineAging, buildSourceBreakdown, gruppiPercorso, gruppiVolumi, percorsoLead, simulaObiettivo,
  type FunnelConversion, type SourceBreakdownRow,
} from "@/lib/reporting/commercialAnalytics";
import { preventiviInAttesa, type CommercialPerformanceReport } from "@/lib/reporting/commercialPerformanceReport";
import {
  autoGranularity, buildCommercialTrend, buildPeriodComparison, TREND_METRICS, valoreVendite, venditeDelPeriodo,
  type CommercialTrendMetric, type CommercialTrendPoint, type PeriodComparisonMetric, type TimeGranularity,
} from "@/lib/reporting/commercialTrend";
import { cn } from "@/lib/utils";
import { useReportPeriod } from "../ReportPeriod";
import { ReportExportMenu } from "../shared/ReportExportMenu";
import { ContattiFase } from "./ContattiFase";
import { PercorsoIncassi, PerditePeriodo } from "./PercorsoIncassi";

type PriorityTone = "critical" | "warning" | "info";

type PriorityAction = {
  title: string;
  detail: string;
  /** Frase con i segnaposto e i suoi valori: a schermo si traduce da qui. */
  detailKey?: string;
  detailValues?: Record<string, string | number>;
  tone: PriorityTone;
  /** La pagina dove si rimedia. */
  dove?: "preventivi" | "opportunita" | "contatti" | "integrazioni";
};

type AdsSalesTotals = ReturnType<typeof useAdsSalesReport>["totals"];

export function CrmSalesReportPanel({
  daysBack: initialDaysBack = 180,
}: {
  daysBack?: number;
}) {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const navigate = useAreaNavigate();
  const prefix = useMarketingRoutePrefix();

  const [granularity, setGranularity] = useState<TimeGranularity | "auto">("auto");
  const [params, setParams] = useSearchParams();
  const compareMode = params.get("confronto") === "yoy" ? "yoy" : "prev";
  function setCompareMode(value: string) {
    const next = new URLSearchParams(params);
    next.set("confronto", value);
    setParams(next, { replace: true });
  }
  const [trendMetric, setTrendMetric] = useState<CommercialTrendMetric>("fatturatoCents");

  // Il periodo è quello in testata, comune a CRM, Call center e Venditori.
  const shared = useReportPeriod();
  const { from, to } = useMemo(() => {
    const ora = new Date();
    return { from: shared?.inizio ?? startOfDay(subDays(ora, initialDaysBack - 1)), to: shared?.fine ?? endOfDay(ora) };
  }, [shared, initialDaysBack]);
  const finestra = { da: from.toISOString(), a: to.toISOString() };
  const baseline = useMemo(() => resolveBaseline(from, to, compareMode), [from, to, compareMode]);
  const periodLabel = shared?.label ?? `${from.toLocaleDateString("it-IT")} – ${to.toLocaleDateString("it-IT")}`;
  const adsDaysBack = Math.max(1, differenceInCalendarDays(to, from));
  const effectiveGranularity = granularity === "auto" ? autoGranularity(from, to) : granularity;

  const commercial = useCommercialPerformanceReport({ companyId, fromDate: from.toISOString(), toDate: to.toISOString() });
  const comparison = useCommercialPerformanceReport({ companyId, fromDate: baseline.from.toISOString(), toDate: baseline.to.toISOString(), soloConfronto: true });
  const ads = useAdsSalesReport({ companyId, daysBack: adsDaysBack, provider: "all", finestra });
  const report = commercial.report;
  const attesa = commercial.isLoading;
  const { canViewMarketingContacts, canViewMarketingOpportunities, canViewPreventivi, canViewMargins, canViewOrders, canViewOrderAmounts } = usePermissions();
  const priorities = buildPriorityActions(report, ads.totals).filter((action) => canViewMargins || !action.title.includes("margini"));
  // anche il periodo di confronto può essere letto solo in parte: le variazioni ne risentono
  const errors = [commercial.error, comparison.error ? tr("Periodo di confronto — {errore}", { errore: comparison.error }) : null, ads.error].filter(Boolean);

  // Una vendita è una trattativa vinta nel periodo: la stessa regola di «Venditori» e di «Oggi». Le trattative arrivano
  // tutte in una lettura sola, quindi il periodo di confronto si conta sulle stesse righe.
  const vendite = useMemo(() => venditeDelPeriodo(commercial.rows.opportunities, from, to), [commercial.rows, from, to]);
  const venditePrima = useMemo(() => venditeDelPeriodo(commercial.rows.opportunities, baseline.from, baseline.to), [commercial.rows, baseline]);
  const venduto = useMemo(() => valoreVendite(vendite), [vendite]);
  const righe = useMemo(() => ({ ...commercial.rows, vendite }), [commercial.rows, vendite]);

  const trend = useMemo(() => buildCommercialTrend(righe, { from, to, granularity: effectiveGranularity }), [righe, from, to, effectiveGranularity]);
  const confronto = useMemo(
    () => new Map(buildPeriodComparison(righe, { ...comparison.rows, vendite: venditePrima }).map((m) => [m.key, m])),
    [righe, comparison.rows, venditePrima],
  );
  const funnelConv = useMemo(() => buildFunnelConversion(righe), [righe]);
  const percorso = useMemo(() => percorsoLead(righe), [righe]);
  const [volumi, setVolumi] = useState(false);
  const sourceRows = useMemo(() => buildSourceBreakdown(righe.contacts, righe.quotes, vendite), [righe, vendite]);
  const aging = useMemo(() => buildPipelineAging(commercial.rows.opportunities), [commercial.rows]);

  const handleSourceDrill = (source: string) => {
    const base = "/azienda/marketing/contatti";
    // "Diretto / Altro" è l'etichetta sintetica dei lead senza fonte → usa il
    // filtro qualità "no_source" già supportato dalla pagina Contatti.
    navigate(
      source === "Diretto / Altro" ? `${base}?qualita=no_source` : `${base}?source=${encodeURIComponent(source)}`,
    );
  };

  const [trattativa, scegliTrattativa] = useState("");
  const [maxOfferte, altreOfferte] = useState(10);
  const sospesi = useMemo(() => preventiviInAttesa(commercial.rows.quotes, commercial.rows.orders, commercial.rows.opportunities), [commercial.rows]);
  const [fase, apriFase] = useState(-1);
  const ids = useMemo(() => fase < 0 ? [] : (volumi ? gruppiVolumi(righe) : gruppiPercorso(righe).ids)[fase], [righe, volumi, fase]);
  const righeExport = () => {
    const rowsCsv: Array<[string, string, string]> = [
      ["Periodo", "Intervallo", periodLabel],
      ["Numeri", "Venduto (trattative vinte)", venduto === null ? "" : formatMoneyCsv(venduto)],
      ["Numeri", "Vendite", String(vendite.length)],
      ["Numeri", "Venduto da Meta e Google", ads.totals.revenueCents === null ? "" : formatMoneyCsv(ads.totals.revenueCents)],
      ["Numeri", "Trattative aperte", formatMoneyCsv(report.forecast.openValueCents)],
      ["Numeri", "Preventivi emessi", String(report.quotes.issued)],
      ["Numeri", "Accettati su emessi %", report.quotes.acceptanceRate === null ? "" : String(report.quotes.acceptanceRate)],
      ["Numeri", "Ordine nei dati /100", String(report.sync.healthScore)],
      ["Percorso dei nuovi contatti", "Nuovi contatti", String(percorso.lead)],
      ["Percorso dei nuovi contatti", "Con appuntamento", String(percorso.appuntamenti)],
      ["Percorso dei nuovi contatti", "Con preventivo", String(percorso.preventivi)],
      ["Percorso dei nuovi contatti", "Clienti", String(percorso.vinti)],
      ["Campagne", "Contatti", String(ads.totals.leads)],
      ["Campagne", "Appuntamenti", String(ads.totals.appointments)],
      ["Campagne", "Vendite", String(ads.totals.won)],
      ["Previsione", "Attesi entro 30 giorni", formatMoneyCsv(report.forecast.weighted30Cents)],
      ["Previsione", "Margine stimato", canViewMargins && report.margin.marginKnownCount ? formatMoneyCsv(report.margin.estimatedMarginCents) : ""],
    ];
    for (const point of trend) {
      rowsCsv.push([
        "Andamento",
        point.label,
        `${point.fatturatoCents === null ? "—" : formatMoneyCsv(point.fatturatoCents)} · ${point.preventivi} preventivi · ${point.lead} contatti · ${point.vinte} vendite`,
      ]);
    }
    return rowsCsv.map(([sezione, metrica, valore]) => ({ sezione, metrica, valore }));
  };

  const comandi = (
    <ComandiPagina
      filtri={(
        <Select value={compareMode} onValueChange={setCompareMode}>
          <SelectTrigger className="h-8 w-auto gap-1.5 text-xs" aria-label={tr("Confronto periodo")}><SelectValue /></SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="prev">{tr("Rispetto al periodo prima")}</SelectItem>
            <SelectItem value="yoy">{tr("Rispetto all'anno scorso")}</SelectItem>
          </SelectContent>
        </Select>
      )}
      azioni={<ReportExportMenu rows={righeExport()} columns={[{ key: "sezione", label: "Sezione" }, { key: "metrica", label: "Metrica" }, { key: "valore", label: "Valore" }]} filenameBase={"report-crm-vendite-" + periodLabel.replaceAll("/", "-")} disabled={attesa || ads.isLoading || errors.length > 0} />}
    />
  );

  if (commercial.error) return <>{comandi}<AvvisoDati grave onRiprova={() => void commercial.refetch()}>{tr("Report CRM non disponibile.")}</AvvisoDati></>;

  // Il confronto letto male non diventa «+100%»: la variazione non si scrive.
  const variazione = (chiave: PeriodComparisonMetric["key"]) => {
    const m = confronto.get(chiave);
    if (!m || comparison.error || comparison.isLoading || m.previous === null) return undefined;
    const prima = m.money ? importoReport(m.previous) : numeroReport(m.previous);
    return { pct: m.deltaPct, prima, nota: tr("prima {valore}", { valore: prima }) };
  };
  const pagine: Record<NonNullable<PriorityAction["dove"]>, string> = {
    preventivi: `${prefix}/preventivi`, opportunita: `${prefix}/opportunita?status=open`, contatti: `${prefix}/contatti`, integrazioni: "/azienda/impostazioni/integrazioni",
  };
  const daFare: RigaDaGuardare[] = priorities.map((p) => ({
    id: p.title, gravita: p.tone === "critical" ? "urgente" : p.tone === "warning" ? "attenzione" : "informativa",
    titolo: tr(p.title), dettaglio: p.detailKey ? tr(p.detailKey, p.detailValues) : tr(p.detail), url: pagine[p.dove ?? "opportunita"],
  }));

  return (
    <div className="space-y-3">
      {comandi}
      {errors.length > 0 && <AvvisoDati onRiprova={() => { void comparison.refetch(); void ads.refetch(); }}>{tr("Dati parziali: {errors}", { errors: errors.join(" · ") })}</AvvisoDati>}

      <FasciaNumeri label={tr("CRM e vendite")}>
        <NumeroChiave icona={CircleDollarSign} tinta={TINTA_DI.contratti} nome={tr("Venduto")} valore={importoReport(venduto)} variazione={variazione("fatturatoCents")} nota={tr("trattative vinte")} attesa={attesa} />
        <NumeroChiave icona={Trophy} tinta={TINTA_DI.contratti} nome={tr("Vendite")} valore={numeroReport(vendite.length)} variazione={variazione("vinte")}
          nota={venduto !== null && vendite.length > 0 ? tr("in media {importo}", { importo: importoReport(Math.round(venduto / vendite.length / 100) * 100) }) : undefined} attesa={attesa} />
        <NumeroChiave icona={Users} tinta={TINTA_DI.lead} nome={tr("Nuovi contatti")} valore={numeroReport(righe.contacts.length)} variazione={variazione("lead")} attesa={attesa} />
        <NumeroChiave icona={FileSignature} tinta={TINTA_DI.preventivi} nome={tr("Preventivi")} valore={numeroReport(righe.quotes.length)} variazione={variazione("preventivi")}
          nota={righe.quotes.length === 0 ? undefined : report.quotes.acceptanceRate === null ? tr("ancora tutti in bozza") : tr("{n} emessi, {percentuale}% accettati", { n: numeroReport(report.quotes.issued), percentuale: numeroReport(report.quotes.acceptanceRate) })} attesa={attesa} />
        <NumeroChiave icona={LineChart} tinta={TINTA_DI.opportunita} nome={tr("Trattative aperte oggi")} valore={importoReport(report.forecast.openValueCents)}
          nota={tr("{importo} attesi entro 30 giorni", { importo: importoReport(report.forecast.weighted30Cents) })} attesa={attesa} to={canViewMarketingOpportunities ? pagine.opportunita : undefined} />
      </FasciaNumeri>
      <CosaConta voci={["vendite", "appuntamenti"]} />

      <div className="grid gap-3 xl:grid-cols-2">
        <Pannello icona={Target} titolo={tr("Da fare adesso")} tinta="oro">
          <DaGuardare voci={daFare} attesa={attesa || ads.isLoading} />
        </Pannello>
        <Pannello icona={Filter} titolo={tr("Dal contatto alla vendita")} tinta="blu"
          azione={(
            <div role="group" aria-label={tr("Dal contatto alla vendita")} className="flex rounded-lg border p-0.5">
              {[false, true].map((v) => (
                <button key={String(v)} type="button" aria-pressed={volumi === v} onClick={() => { setVolumi(v); apriFase(-1); }}
                  className="rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground">
                  {tr(v ? "Tutto il periodo" : "Solo nuovi contatti")}
                </button>
              ))}
            </div>
          )}>
          {attesa ? <Attesa righe={4} /> : (
            <CommercialFunnel fase={fase} apri={canViewMarketingContacts ? apriFase : undefined} conv={volumi ? { ...funnelConv, convLeadAppt: null, convApptQuote: null, convQuoteWon: null } : percorso} />
          )}
          <p className="mt-2.5 text-xs text-muted-foreground max-sm:hidden">
            {volumi ? tr("Persone diverse in ogni passo, anche arrivate prima del periodo.") : tr("Contatti arrivati nel periodo che fanno i passi in ordine: la percentuale è sul passo prima.")}
          </p>
          {fase >= 0 && companyId && canViewMarketingContacts && !attesa && <ContattiFase key={fase} azienda={companyId} ids={ids} chiudi={() => apriFase(-1)} />}
        </Pannello>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <Pannello icona={TrendingUp} titolo={tr("Andamento nel tempo")} tinta="blu" className="max-sm:hidden"
          azione={(
            <div className="flex items-center gap-1.5">
              <Select value={trendMetric} onValueChange={(v) => setTrendMetric(v as CommercialTrendMetric)}>
                <SelectTrigger className="h-8 w-auto gap-1.5 text-xs" aria-label={tr("Cosa mostrare")}><SelectValue /></SelectTrigger>
                <SelectContent align="end">{TREND_METRICS.filter((m) => canViewMargins || m.key !== "marginePct").map((m) => <SelectItem key={m.key} value={m.key}>{tr(m.label)}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={effectiveGranularity} onValueChange={(v) => setGranularity(v as TimeGranularity)}>
                <SelectTrigger className="h-8 w-auto gap-1.5 text-xs" aria-label={tr("Raggruppa per")}><SelectValue /></SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="day">{tr("Giorno")}</SelectItem>
                  <SelectItem value="week">{tr("Settimana")}</SelectItem>
                  <SelectItem value="month">{tr("Mese")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}>
          {attesa ? <Skeleton className="h-56 w-full rounded-lg" /> : trend.some((p) => p[trendMetric]) ? <TrendChart data={trend} metric={trendMetric} /> : <Vuoto>{tr("Nessun dato nel periodo selezionato.")}</Vuoto>}
        </Pannello>
        <Pannello icona={Megaphone} titolo={tr("Da dove arrivano le vendite")} tinta="cielo">
          <SourceBreakdownTable rows={sourceRows} margine={canViewMargins} loading={attesa} onDrill={canViewMarketingContacts ? handleSourceDrill : undefined} />
          <CosaConta voci={["fonti"]} />
        </Pannello>
      </div>

      {!attesa && (report.forecast.monthlyTargetCents ?? 0) > 0 && (
        <ObiettivoMese vintoCents={report.forecast.wonThisMonthCents ?? 0} obiettivoCents={report.forecast.monthlyTargetCents ?? 0} />
      )}

      {!attesa && <Approfondimenti>
        {canViewPreventivi && (
          <Approfondimento icona={FileClock} titolo={tr("Preventivi inviati in attesa di risposta")} conta={sospesi.length}>
            {sospesi.length === 0 ? <Vuoto>{tr("Nessun preventivo in attesa.")}</Vuoto> : (
              <ul className="divide-y divide-border/60">
                {sospesi.slice(0, maxOfferte).map((q) => (
                  <li key={q.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                    <Link className="min-w-0 flex-1 basis-52 truncate font-medium text-foreground hover:underline" to={prefix + "/preventivi/" + q.id}>{[q.quote_number || tr("Preventivo"), q.title].filter(Boolean).join(" · ")}</Link>
                    <span className="text-xs text-muted-foreground">{tr("inviato {n} giorni fa", { n: Math.max(0, differenceInCalendarDays(new Date(), new Date(q.sent_at!))) })}{/^(expired|scaduta|scaduto)$/.test(q.status ?? "") && ` · ${tr("scaduto")}`}</span>
                    {q.opportunity_id && canViewMarketingOpportunities && canViewMarketingContacts
                      ? <Button type="button" variant="outline" size="sm" className="h-8 text-xs" onClick={() => scegliTrattativa(q.opportunity_id!)}>{tr("Apri trattativa")}</Button>
                      : q.contact_id && canViewMarketingContacts && <Button asChild variant="outline" size="sm" className="h-8 text-xs"><Link to={prefix + "/contatti/" + q.contact_id}>{tr("Apri contatto")}</Link></Button>}
                  </li>
                ))}
              </ul>
            )}
            {maxOfferte < sospesi.length && <Button type="button" variant="ghost" size="sm" onClick={() => altreOfferte(maxOfferte + 20)}>{tr("Mostra altri")}</Button>}
          </Approfondimento>
        )}
        <PerditePeriodo righe={commercial.rows.opportunities} da={from} a={to} />
        <PercorsoIncassi ordini={commercial.rows.orders} />
        {canViewOrders && canViewOrderAmounts && venduto !== null && !errors.length && (
          <Approfondimento icona={Calculator} titolo={tr("Quanti contatti servono per raggiungere l’obiettivo?")}>
            <SimulatoreObiettivo key={"sim" + companyId + periodLabel} valore={venduto} vendite={vendite.length} percorso={percorso} />
          </Approfondimento>
        )}
        <Approfondimento icona={BarChart3} titolo={tr("Dettaglio operativo")} nota={tr("preventivi, previsione, qualità dei contatti, perdite")}>
          <DetailPanel title={tr("Preventivi e tempi")}>
            <FasciaNumeri>
              <Dato nome={tr("Emessi")} valore={report.quotes.issued} />
              <Dato nome={tr("Accettati")} valore={report.quotes.accepted} />
              <Dato nome={tr("Rifiutati")} valore={report.quotes.rejected} />
              <Dato nome={tr("Da appuntamento a preventivo")} valore={report.quotes.avgAppointmentToQuoteDays === null ? "—" : tr("{n} giorni", { n: numeroReport(report.quotes.avgAppointmentToQuoteDays) })} />
              <Dato nome={tr("Da preventivo a commessa")} valore={report.quotes.avgQuoteToSaleDays === null ? "—" : tr("{n} giorni", { n: numeroReport(report.quotes.avgQuoteToSaleDays) })} />
            </FasciaNumeri>
          </DetailPanel>
          <DetailPanel title={tr("Previsione e margine")}>
            <FasciaNumeri>
              <Dato nome={tr("Oggi e prossimi 30 giorni")} valore={importoReport(report.forecast.weighted30Cents)} />
              <Dato nome={tr("Dal giorno 31 al 60")} valore={importoReport(report.forecast.weighted60Cents)} />
              <Dato nome={tr("Dal giorno 61 al 90")} valore={importoReport(report.forecast.weighted90Cents)} />
              {canViewMargins && <Dato nome={tr("Margine stimato")} valore={report.margin.marginKnownCount ? importoReport(report.margin.estimatedMarginCents) : "—"} nota={tr("noto sul {n}% del valore", { n: numeroReport(report.margin.coveragePct) })} />}
              {canViewMargins && <Dato nome={tr("Margine medio")} valore={percentoReport(report.margin.averageMarginPct)} />}
            </FasciaNumeri>
            {aging.stale90 > 0 && (
              <p className="mt-2 text-xs font-medium text-orange-700 dark:text-orange-300">{tr("{n} trattative aperte da oltre 90 giorni ({importo}): da chiudere o archiviare.", { n: aging.stale90, importo: importoReport(aging.staleValueCents) })}</p>
            )}
          </DetailPanel>
          <div className="grid gap-4 xl:grid-cols-2">
            <DetailPanel title={tr("Qualità dei contatti")}>
              <FasciaNumeri>
                <Dato nome={tr("Totali")} valore={report.leadQuality.total} />
                <Dato nome={tr("Buoni")} valore={report.leadQuality.good} />
                <Dato nome={tr("Punteggio basso")} valore={report.leadQuality.poor} />
                <Dato nome={tr("Da valutare")} valore={report.sync.unscoredLeads} />
                <Dato nome={tr("Punteggio medio")} valore={numeroReport(report.leadQuality.averageScore)} />
              </FasciaNumeri>
              <LeadSegmentTable rows={report.leadQuality.topSegments} />
            </DetailPanel>
            <DetailPanel title={tr("Perdite storiche e preventivi rifiutati nel periodo")}>
              <LossReasonsList rows={report.lossReasons} perVenditore={report.lossByOwner ?? []} />
            </DetailPanel>
          </div>
        </Approfondimento>
        <Approfondimento icona={Megaphone} titolo={tr("Campagne che portano vendite")} nota="Meta, Google" conta={ads.error ? undefined : importoReport(ads.totals.revenueCents)}>
          <AdsSalesReportPanel offerte={canViewMargins && canViewPreventivi ? commercial.rows.quotes : undefined} finestra={finestra} provider="all" daysBack={adsDaysBack} compact senzaTitolo />
        </Approfondimento>
      </Approfondimenti>}

      {companyId && trattativa && canViewPreventivi && canViewMarketingOpportunities && canViewMarketingContacts && <Suspense fallback={<p role="status">{tr("Caricamento…")}</p>}>
        <DettaglioTrattativa azienda={companyId} id={trattativa} chiudi={() => scegliTrattativa("")} />
      </Suspense>}
    </div>
  );
}

export function buildPriorityActions(report: CommercialPerformanceReport, adsTotals: AdsSalesTotals): PriorityAction[] {
  const actions: PriorityAction[] = [];
  const aggiungi = (title: string, detail: string, tone: PriorityTone, dove: PriorityAction["dove"], valori?: Record<string, string | number>) =>
    actions.push({ title, detail, tone, dove, ...(valori && { detailKey: detail, detailValues: valori }) });

  if (report.sync.healthScore < 90) {
    aggiungi("Collega preventivi, trattative e appuntamenti", "{n} collegamenti mancanti: senza, i numeri qui sotto sono incompleti.",
      report.sync.healthScore < 70 ? "critical" : "warning", "preventivi", { n: report.sync.totalIssues });
  }
  if (report.forecast.openWithoutNextStep > 0) {
    aggiungi("Decidi il prossimo passo delle trattative", "{n} trattative aperte senza prossima azione.", "warning", "opportunita", { n: report.forecast.openWithoutNextStep });
  }
  // Un giudizio sulla qualità chiede abbastanza casi: con due contatti direbbe solo com'è andata a quei due.
  if (report.leadQuality.poor >= CASI_MINIMI && report.leadQuality.poor >= report.leadQuality.good) {
    aggiungi("Guarda da dove arrivano i contatti scarsi", "{scarsi} contatti con punteggio basso su {totale}: controlla zona, urgenza e budget.", "warning", "contatti",
      { scarsi: report.leadQuality.poor, totale: report.leadQuality.total });
  }
  if ((adsTotals.leads > 0 || adsTotals.won > 0) && adsTotals.spendCents === 0) {
    aggiungi("Collega la spesa delle campagne", "Ci sono contatti da Meta e Google, ma senza la spesa non si sa quanto costa una vendita.", "info", "integrazioni");
  }
  if (report.margin.coveragePct < 80 && report.quotes.issued > 0) {
    aggiungi("Completa margini e costi interni", "Margine noto per ora: {percentuale}% del valore.", "info", "preventivi", { percentuale: report.margin.coveragePct });
  }
  if (adsTotals.leads >= CASI_MINIMI && adsTotals.won === 0) {
    aggiungi("Le campagne portano contatti ma non vendite", "{n} contatti e nessuna vendita: prima richiamali e manda i preventivi, poi tocca gli annunci.", "warning", "contatti", { n: adsTotals.leads });
  }
  return actions.slice(0, 4);
}

function CommercialFunnel({ conv, fase, apri }: { conv: FunnelConversion; fase: number; apri?: (i: number) => void }) {
  const t = useT();
  // 15/11/2026: la barra più lunga è il passo più grande (gli appuntamenti possono superare i
  // contatti del periodo: comprendono quelli arrivati prima).
  const max = Math.max(conv.lead, conv.appuntamenti, conv.preventivi, conv.vinti, 1);
  const passi = [
    { nome: t("Nuovi contatti"), valore: conv.lead, conv: null as number | null, tinta: TINTA_DI.lead },
    { nome: t("Primo appuntamento"), valore: conv.appuntamenti, conv: conv.convLeadAppt, tinta: TINTA_DI.appuntamenti },
    { nome: t("Preventivi"), valore: conv.preventivi, conv: conv.convApptQuote, tinta: TINTA_DI.preventivi },
    { nome: t("Clienti"), valore: conv.vinti, conv: conv.convQuoteWon, tinta: TINTA_DI.contratti },
  ];
  return (
    <ul className="space-y-1">
      {passi.map((s, i) => {
        const corpo = <>
          <span className="flex items-baseline justify-between gap-3 text-sm">
            <span>{s.nome}</span>
            <span className="font-bold tabular-nums">{s.valore}{s.conv != null && s.conv <= 100 && <span className="ml-1.5 text-xs font-normal text-muted-foreground">{percentoReport(s.conv)}</span>}</span>
          </span>
          <span aria-hidden="true" className="mt-1 block h-2 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full" style={{ width: `${s.valore > 0 ? Math.max(1.5, (s.valore / max) * 100) : 0}%`, background: coloreTinta(s.tinta) }} />
          </span>
        </>;
        return (
          <li key={s.nome}>
            {apri && s.valore > 0
              ? <button type="button" aria-pressed={fase === i} title={t("Vedi contatti")} onClick={() => apri(fase === i ? -1 : i)} className="-mx-1.5 block w-[calc(100%+0.75rem)] rounded-lg px-1.5 py-1 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted">{corpo}</button>
              : <div className="py-1">{corpo}</div>}
          </li>
        );
      })}
    </ul>
  );
}

function DetailPanel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="min-w-0"><h3 className="mb-1.5 text-sm font-semibold text-foreground">{title}</h3>{children}</section>;
}

function LeadSegmentTable({ rows }: { rows: Array<{ label: string; leads: number; good: number; poor: number; averageScore: number | null }> }) {
  const t = useT();
  if (!rows.length) return <Vuoto>{t("Nessun contatto con punteggio nel periodo.")}</Vuoto>;
  return (
    <div className={cn("mt-2", TABELLA_REPORT)}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("Segmento")}</TableHead>
            <TableHead className="text-right">{t("Contatti")}</TableHead>
            <TableHead className="text-right">{t("Buoni")}</TableHead>
            <TableHead className="text-right">{t("Scarsi")}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, 5).map((row) => (
            <TableRow key={row.label}>
              <TableCell className="font-medium">{row.label}</TableCell>
              <TableCell className="text-right tabular-nums">{row.leads}</TableCell>
              <TableCell className="text-right tabular-nums">{row.good}</TableCell>
              <TableCell className="text-right tabular-nums">{row.poor}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function LossReasonsList({ rows, perVenditore }: {
  rows: Array<{ reason: string; count: number; valueCents: number }>;
  perVenditore: Array<{ ownerId: string | null; count: number; valueCents: number; topReason: string }>;
}) {
  const tr = useT();
  const [tutti, setTutti] = useState(false);
  const { data: staff = [] } = useCompanyStaff();
  const nome = (id: string | null) => (id ? staff.find((s) => s.id === id)?.name || tr("Venditore") : tr("Senza venditore"));
  if (!rows.length) return <Vuoto>{tr("Nessun motivo di perdita registrato nel periodo.")}</Vuoto>;
  return (
    <div className="space-y-2">
      <BarreConfronto righe={rows.slice(0, tutti ? rows.length : 5).map((r) => ({ id: r.reason, nome: r.reason, valore: r.count, testo: String(r.count), nota: importoReport(r.valueCents) }))} />
      {rows.length > 5 && (
        <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setTutti((v) => !v)}>
          {tutti ? tr("Mostra i primi 5") : tr("Mostra tutti i {n} motivi", { n: rows.length })}
        </Button>
      )}
      {perVenditore.length > 0 && <>
        <p className="pt-1 text-xs font-semibold text-muted-foreground">{tr("Perse per venditore")}</p>
        <ul className="divide-y divide-border/60">
          {perVenditore.slice(0, 8).map((v) => (
            <li key={v.ownerId ?? "nessuno"} className="flex items-baseline gap-3 py-1">
              <span className="min-w-0 flex-1 truncate">{nome(v.ownerId)} <span className="text-xs text-muted-foreground">{v.topReason}</span></span>
              <span className="tabular-nums">{v.count}</span>
              <span className="tabular-nums">{importoReport(v.valueCents)}</span>
            </li>
          ))}
        </ul>
      </>}
    </div>
  );
}

function SourceBreakdownTable({ rows, margine, loading, onDrill }: {
  rows: SourceBreakdownRow[]; margine: boolean; loading: boolean; onDrill?: (source: string) => void;
}) {
  const t = useT();
  if (loading) return <Attesa righe={5} />;
  if (!rows.length) return <Vuoto>{t("Nessuna fonte con dati nel periodo.")}</Vuoto>;
  return (
    <div className={TABELLA_REPORT}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t("Fonte")}</TableHead>
            <TableHead className="text-right">{t("Contatti")}</TableHead>
            <TableHead className="text-right">{t("Vendite")}</TableHead>
            <TableHead className="text-right">{t("Venduto")}</TableHead>
            {margine && <TableHead className="text-right">{t("Margine")}</TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(0, 7).map((row) => (
            <TableRow key={row.source}>
              <TableCell className="font-medium">
                {onDrill
                  ? <button type="button" onClick={() => onDrill(row.source)} title={t("Apri i contatti con fonte \"{source}\"", { source: row.source })} className="inline-flex items-center gap-1 rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      {row.source}<ChevronRight aria-hidden="true" className="h-3 w-3 text-muted-foreground" />
                    </button>
                  : row.source}
              </TableCell>
              <TableCell className="text-right tabular-nums">{row.lead}</TableCell>
              <TableCell className="text-right tabular-nums">{row.vinti}</TableCell>
              <TableCell className="text-right font-semibold tabular-nums">{importoReport(row.fatturatoCents)}</TableCell>
              {margine && <TableCell className="text-right tabular-nums">{percentoReport(row.marginePct)}</TableCell>}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

function TrendChart({ data, metric }: { data: CommercialTrendPoint[]; metric: CommercialTrendMetric }) {
  const t = useT();
  const meta = TREND_METRICS.find((m) => m.key === metric);
  const isMoney = !!meta?.money;
  const isPercent = !!meta?.percent;
  const labelForMetric = meta ? t(meta.label) : "";
  const id = idSvg(useId());
  const fermo = usePreferisceMenoMovimento();
  const colore = COLORI_GRAFICO.blu;
  const fmt = (v: number) => (isMoney ? importoReport(v) : isPercent ? percentoReport(v) : numeroReport(v));
  return (
    <div className="h-60 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 12, left: 4, bottom: 4 }}>
          {defsGrafico(id, { serie: colore })}
          <CartesianGrid strokeDasharray="4 6" stroke="hsl(var(--border))" vertical={false} />
          <XAxis dataKey="label" tick={TESTO_ASSE} tickLine={false} axisLine={false} tickMargin={8} minTickGap={16} />
          <YAxis tick={TESTO_ASSE} tickLine={false} axisLine={false} width={isMoney ? 64 : 40} allowDecimals={false}
            tickFormatter={(value) => (isMoney ? euroAsse(Number(value) / 100) : isPercent ? `${value}%` : numeroReport(Number(value)))} />
          <RechartsTooltip
            cursor={{ stroke: colore, strokeOpacity: 0.35, strokeDasharray: "3 3" }}
            content={(p) => (
              <TooltipScheda
                active={p.active}
                payload={(p.payload ?? []).filter((x) => x.name !== "area").map((x) => ({ ...x, name: labelForMetric })) as never}
                label={String(p.label ?? "")}
                formato={(v) => fmt(v)}
              />
            )}
          />
          <Area type="monotone" dataKey={metric} name="area" stroke="none" fill={`url(#${id}-sfuma-serie)`} connectNulls isAnimationActive={!fermo} animationDuration={900} activeDot={false} legendType="none" />
          <Line type="monotone" dataKey={metric} stroke={colore} strokeWidth={2.5} dot={false} activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--background))", fill: colore }} connectNulls isAnimationActive={!fermo} animationDuration={900} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Il venduto del mese contro l'obiettivo mensile (se c'è). */
function ObiettivoMese({ vintoCents, obiettivoCents }: { vintoCents: number; obiettivoCents: number }) {
  const t = useT();
  const pct = obiettivoCents > 0 ? (vintoCents / obiettivoCents) * 100 : 0;
  const oggi = new Date();
  const giorniRimasti = new Date(oggi.getFullYear(), oggi.getMonth() + 1, 0).getDate() - oggi.getDate();
  const manca = Math.max(0, obiettivoCents - vintoCents);
  return (
    <FasciaNumeri titolo={t("Obiettivo del mese")} icona={Target}>
      <Dato nome={t("Raggiunto")} valore={`${Math.round(pct)}%`} nota={pct >= 100 ? t("raggiunto") : t("{giorniRimasti} giorni alla fine del mese", { giorniRimasti })} />
      <Dato nome={t("Venduto")} valore={importoReport(vintoCents)} />
      <Dato nome={t("Obiettivo")} valore={importoReport(obiettivoCents)} />
      <Dato nome={t("Manca")} valore={manca === 0 ? t("niente") : importoReport(manca)} />
    </FasciaNumeri>
  );
}

const DettaglioTrattativa = lazy(() => import("../SchedaReport"));

function resolveBaseline(from: Date, to: Date, mode: "prev" | "yoy"): { from: Date; to: Date } {
  if (mode === "yoy") return { from: subYears(from, 1), to: subYears(to, 1) };
  // Gli stessi giorni, subito prima: finisce un istante prima che cominci il periodo, così niente si conta due volte.
  const giorni = differenceInCalendarDays(to, from) + 1;
  return { from: subDays(from, giorni), to: new Date(from.getTime() - 1) };
}

/** Importi per il CSV: sempre in formato italiano, qualunque sia la lingua dell'app. */
function formatMoneyCsv(cents: number) {
  if (!cents) return "0 €";
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2, useGrouping: "always" }).format(cents / 100);
}

function SimulatoreObiettivo({ valore, vendite, percorso }: { valore: number; vendite: number; percorso: ReturnType<typeof percorsoLead> }) {
  const tr = useT();
  const percentuale = (n: number, d: number) => d ? String(Math.round(n * 10000 / d) / 100) : "";
  const [campi, cambia] = useState(["", vendite && valore > 0 ? String(Math.round(valore / vendite) / 100) : "",
    percentuale(percorso.vinti, percorso.appuntamenti), percentuale(percorso.appuntamenti, percorso.lead)]);
  const [target, medio, chiusura, prenotazione] = campi.map(Number);
  const risultato = simulaObiettivo(Math.round(target * 100), valore, Math.round(medio * 100), chiusura, prenotazione);
  return <>
    <p className="text-xs text-muted-foreground">{tr("Vendite del periodo")}: <b className="text-foreground">{importoReport(valore)}</b>. {tr("Valore medio e percentuali partono dai numeri del periodo: puoi cambiarli.")}</p>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {["Obiettivo di vendita (€)", "Vendita media (€)", "Da appuntamento a cliente (%)", "Da contatto ad appuntamento (%)"].map((label, i) =>
        <label key={label} className="flex flex-col justify-between gap-1 text-xs">{tr(label)}
          <Input type="number" step="0.01" min="0.01" max={i > 1 ? 100 : undefined} className="h-9"
            value={campi[i]} onChange={(e) => cambia(campi.map((v, j) => j === i ? e.target.value : v))} />
        </label>)}
    </div>
    <div aria-live="polite">
      {!risultato ? <p className="text-xs text-muted-foreground">{tr("Inserisci un obiettivo positivo per simulare il periodo.")}</p> : !risultato.gap ? <p>{tr("Obiettivo raggiunto")}</p> :
        <><FasciaNumeri>
          {[["Mancano", importoReport(risultato.gap)], ["Nuovi clienti", risultato.clienti], ["Appuntamenti", risultato.appuntamenti], ["Contatti", risultato.lead]].map(([label, n]) =>
            <Dato key={label} nome={tr(String(label))} valore={n ?? "—"} />)}
        </FasciaNumeri>{risultato.lead === null && <p className="mt-2 text-xs">{tr("Per completare la stima indica una media positiva e percentuali maggiori di zero fino al 100%.")}</p>}</>}
    </div>
  </>;
}
