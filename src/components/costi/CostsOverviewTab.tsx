import { COST_ID_PREFIX } from "@/lib/forecastTypes";
// ============================================================================
// CostsOverviewTab — "dove vanno i soldi", per mese / trimestre / anno
// ============================================================================
// Vista di comprensione (non operativa): totale del periodo, quanto è già
// stato pagato, ripartizione per voce di spesa (Personale, Materiali, Squadre
// esterne, Provvigioni + categorie manuali) con drill-down cliccabile e
// confronto col periodo precedente + trend 12 mesi (cliccabile per navigare).
// Riusa le stesse query della gestione spese (cache react-query condivisa).
// La logica di aggregazione è una funzione pura (buildCostsOverview) coperta
// da test in src/test/logic/costsOverviewPeriodi.test.ts.
// ============================================================================

import { ResiduoTesoreria } from "./ResiduoTesoreria";
import { useId, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  addMonths, endOfMonth, endOfQuarter, endOfYear, format, getQuarter, isWithinInterval,
  parseISO, startOfDay, startOfMonth, startOfQuarter, startOfYear, subMonths,
} from "date-fns";
import { ArrowRight, ChevronLeft, Wallet } from "lucide-react";
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";

import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadCatalogPages } from "@/lib/listino/loadCatalogPages";
import { useAuth } from "@/contexts/AuthContext";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Ciambella } from "@/components/charts/grafici/Ciambella";
import { voceCosto } from "@/lib/costi/voceCosto";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { calculateGrossFromNet } from "@/lib/vatUtils";
import { useCompanyCostsData, type UnifiedCost } from "@/hooks/useCompanyCostsData";
import { partiPerCategoria } from "@/lib/costi/partiPerCategoria";
import { EMPLOYEE_PROJECTION_MONTHS, computeCostiSenzaScadenza } from "@/lib/costsUtils";
import { MonthPicker, type PeriodMode } from "./MonthPicker";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions } from "@/hooks/usePermissions";
import { puoModificareCosti } from "@/lib/permessi/modificaSegueVisibilita";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { KpiMobili } from "@/components/mobile/FiltriMobile";
import { COLORI_GRAFICO, PillolaVariazione, TESTO_ASSE, TooltipScheda, defsGrafico, euroAsse, idSvg } from "@/components/charts/grafici/comune";
import { usePreferisceMenoMovimento } from "@/hooks/usePreferisceMenoMovimento";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// Filtri neutri: la Panoramica lavora sempre sul dataset completo e filtra
// per periodo lato client (le query sono condivise con la tab Spese).
const NEUTRAL_FILTERS = {
  periodFilter: "all" as const,
  statusFilter: "all" as const,
  searchQuery: "",
  supplierFilter: "all",
  categoryFilter: "all",
  originFilter: "all" as const,
  customDateRange: null as null,
  statusTabFilter: "all" as const,
};

// Normalizzazione categoria → macro-voce leggibile
function macroVoce(cost: UnifiedCost): string {
  return voceCosto(cost.category);
}

const VOCE_COLORS = [
  "#f97316", // orange — Personale (di solito la voce più grossa)
  "hsl(var(--chart-1))", // blu del marchio
  "hsl(var(--chart-4))", // grigio azzurro
  "#10b981", // emerald
  "#38bdf8", // azzurro
  "#a16207", // terra
  "#64748b", // slate
  "#14b8a6", // teal
  "#ef4444", // red
  "rgb(163 181 205)", // blu chiaro
];

interface VocePeriodo {
  nome: string;
  totale: number;
  pagato: number;
  count: number;
  costs: UnifiedCost[];
}

export interface TrendPoint {
  key: string;
  label: string;
  date: Date;
  personale: number;
  altro: number;
  totale: number;
  inPeriodo: boolean;
}

function parseDue(value?: string | null): Date | null {
  if (!value || value === "9999-12-31") return null;
  const d = parseISO(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Intervallo del periodo selezionato per la modalità scelta. */
export function periodRange(month: Date, mode: PeriodMode): { start: Date; end: Date } {
  if (mode === "anno") return { start: startOfYear(month), end: endOfYear(month) };
  if (mode === "trimestre") return { start: startOfQuarter(month), end: endOfQuarter(month) };
  return { start: startOfMonth(month), end: endOfMonth(month) };
}

/** Etichetta umana del periodo ("luglio", "3° trimestre", "2026"). */
export function periodLabel(month: Date, mode: PeriodMode): string {
  if (mode === "anno") return format(month, "yyyy");
  if (mode === "trimestre") return `${getQuarter(month)}° trimestre`;
  return format(month, "MMMM", { locale: dateFnsCampo() });
}

/**
 * Aggregazione pura della Panoramica costi: voci del periodo, KPI,
 * totale del periodo precedente (stessa ampiezza) e trend 12 mesi.
 * Esportata per i test.
 */
export function buildCostsOverview(allCosts: UnifiedCost[], month: Date, mode: PeriodMode) {
  allCosts=allCosts.filter(c=>!c.annullato_il);
  const { start, end } = periodRange(month, mode);
  const stepMonths = mode === "anno" ? 12 : mode === "trimestre" ? 3 : 1;
  const prev = periodRange(subMonths(start, stepMonths), mode);

  // Trend: ultimi 12 mesi fino al mese selezionato (sempre mensile,
  // qualunque sia la modalità: è la lente per scegliere dove zoomare)
  const trendKeys: { key: string; label: string; date: Date }[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = startOfMonth(subMonths(month, i));
    trendKeys.push({ key: format(d, "yyyy-MM"), label: format(d, "MMM", { locale: dateFnsCampo() }), date: d });
  }
  const trendMap = new Map(trendKeys.map((t) => [t.key, { personale: 0, altro: 0 }]));

  const inPeriod: UnifiedCost[] = [];
  let totalePrec = 0;

  for (const c of allCosts) {
    const due = parseDue(c.due_date);
    if (!due) continue;
    const amount = Number(c.amount) || 0;
    if (isWithinInterval(due, { start, end })) inPeriod.push(c);
    if (isWithinInterval(due, prev)) totalePrec += amount;
    const bucket = trendMap.get(format(startOfMonth(due), "yyyy-MM"));
    if (bucket) {
      // Una fattura divisa per categoria (conti per riga) si conta per parti.
      for (const p of partiPerCategoria(c, amount)) {
        if (macroVoce({ ...c, category: p.categoria ?? "" }) === "Personale") bucket.personale += p.importo;
        else bucket.altro += p.importo;
      }
    }
  }

  const byVoce = new Map<string, VocePeriodo>();
  let totalePeriodo = 0;
  let pagatoPeriodo = 0;
  let personaleStimato = 0;
  let altriModuli = 0;
  let registrati = 0;
  for (const c of inPeriod) {
    const amount = Number(c.amount) || 0;
    totalePeriodo += amount;
    const stima = c.id.startsWith(COST_ID_PREFIX.EMPLOYEE_SALARY);
    if (stima) personaleStimato += amount;
    else if (c.isFromOrder) altriModuli += amount;
    else registrati += amount;
    if (!stima && c.is_paid) pagatoPeriodo += amount;
    // Una fattura divisa per categoria entra in ogni voce con la sua parte.
    for (const p of partiPerCategoria(c, amount)) {
      const nome = macroVoce({ ...c, category: p.categoria ?? "" });
      let v = byVoce.get(nome);
      if (!v) {
        v = { nome, totale: 0, pagato: 0, count: 0, costs: [] };
        byVoce.set(nome, v);
      }
      v.totale += p.importo;
      if (!stima && c.is_paid) v.pagato += p.importo;
      if (!v.costs.includes(c)) { v.count += 1; v.costs.push(c); }
    }
  }

  const voci = Array.from(byVoce.values()).sort((a, b) => b.totale - a.totale);
  voci.forEach((v) => v.costs.sort((a, b) => Number(b.amount) - Number(a.amount)));

  const trend: TrendPoint[] = trendKeys.map((t) => {
    const bucket = trendMap.get(t.key)!;
    const personale = Math.round(bucket.personale);
    const altro = Math.round(bucket.altro);
    return {
      ...t,
      personale,
      altro,
      totale: personale + altro,
      inPeriodo: isWithinInterval(t.date, { start, end }),
    };
  });

  return {
    voci,
    totalePeriodo,
    pagatoPeriodo,
    personaleStimato,
    altriModuli,
    registrati,
    daPagarePeriodo: registrati + altriModuli - pagatoPeriodo,
    totalePrec,
    trend,
    // Fuori da ogni periodo per definizione: dichiarati, non nascosti.
    senzaScadenza: computeCostiSenzaScadenza(allCosts),
  };
}

/** Di che natura è un costo: prima la commessa, poi fisso o variabile come nelle due schede. */
export type NaturaCosto = "fissi" | "variabili" | "commessa";
export function naturaCosto(c: Pick<UnifiedCost, "cost_type" | "order_id" | "order">): NaturaCosto {
  if (c.order_id || c.order) return "commessa";
  return c.cost_type === "fixed" ? "fissi" : "variabili";
}

/** Il periodo diviso per natura: le tre parti sommano sempre al totale del periodo. */
export function dividiPerNatura(costs: UnifiedCost[], month: Date, mode: PeriodMode): Record<NaturaCosto, { totale: number; count: number }> {
  const { start, end } = periodRange(month, mode);
  const esito = { fissi: { totale: 0, count: 0 }, variabili: { totale: 0, count: 0 }, commessa: { totale: 0, count: 0 } };
  for (const c of costs) {
    if (c.annullato_il) continue;
    const due = parseDue(c.due_date);
    if (!due || !isWithinInterval(due, { start, end })) continue;
    const parte = esito[naturaCosto(c)];
    parte.totale += Number(c.amount) || 0;
    parte.count += 1;
  }
  return esito;
}

/** Cosa c'è da pagare: le stime del personale restano fuori, non sono un debito con una data. */
/** Rata ancora aperta di un costo: `residuo` è quanto manca (IVA compresa), vuoto se non si può leggere. */
export interface RataAperta { id: string; scadenza: string; residuo: number | null }
/** Una riga di «Cosa devi pagare»: il costo, o una sua rata con quello che ne resta. */
export type DaPagare = UnifiedCost & { chiave?: string; daPagare?: number | null };

export function costiDaPagare(costs: UnifiedCost[], oggi: Date, rate?: Map<string, RataAperta[]>) {
  const scaduti: DaPagare[] = [], prossimi: DaPagare[] = [];
  for (const c of costs) {
    if (c.annullato_il || c.is_paid || c.id.startsWith(COST_ID_PREFIX.EMPLOYEE_SALARY)) continue;
    // Con le rate contano loro: la data e quello che resta, tolti acconti e banca.
    const voci: DaPagare[] = rate?.get(c.id)
      ?.filter((r) => r.residuo === null || r.residuo > 0)
      .map((r) => ({ ...c, chiave: r.id, due_date: r.scadenza, daPagare: r.residuo })) ?? [c];
    for (const v of voci) {
      const due = parseDue(v.due_date);
      if (due) (due < oggi ? scaduti : prossimi).push(v);
    }
  }
  prossimi.sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : Number(b.daPagare ?? b.amount) - Number(a.daPagare ?? a.amount)));
  return { scaduti, prossimi };
}

const MODE_OPTIONS: { id: PeriodMode; label: string }[] = [
  { id: "mese", label: "Mese" },
  { id: "trimestre", label: "Trimestre" },
  { id: "anno", label: "Anno" },
];

export function CostsOverviewTab({
  month,
  onMonthChange,
}: {
  month: Date;
  onMonthChange: (m: Date) => void;
}) {
  const tr = useT();
  const telefono = useIsMobile(640);
  const permissions = usePermissions();
  const stretto = useIsMobile(1280);
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const data = useCompanyCostsData(companyId, NEUTRAL_FILTERS);
  const [drillVoce, setDrillVoce] = useState<string | null>(null);
  const [mode, setMode] = useState<PeriodMode>("mese");

  const allCosts = data.allCostsUnfiltered as UnifiedCost[];

  const [, setSearchParams] = useSearchParams();
  const { voci, totalePeriodo, personaleStimato, registrati, altriModuli, totalePrec, trend, senzaScadenza } = useMemo(
    () => buildCostsOverview(allCosts, month, mode),
    [allCosts, month, mode],
  );
  const nature = useMemo(() => dividiPerNatura(allCosts, month, mode), [allCosts, month, mode]);
  const rate = useRateAperte(companyId);
  const daPagare = useMemo(() => {
    const oggi = startOfDay(new Date());
    if (rate.data) return costiDaPagare(allCosts, oggi, rate.data);
    // Finché le rate non sono lette (o non si leggono) l'elenco c'è, gli importi no: l'intero sarebbe sbagliato.
    const { scaduti, prossimi } = costiDaPagare(allCosts, oggi);
    const senzaImporto = (c: DaPagare): DaPagare => ({ ...c, daPagare: null });
    return { scaduti: scaduti.map(senzaImporto), prossimi: prossimi.map(senzaImporto) };
  }, [allCosts, rate.data]);
  const idTrend = idSvg(useId());
  const fermoTrend = usePreferisceMenoMovimento();
  // Riga sopra il grafico: mese più caro, media dei 12 mesi, ultimo mese contro la media.
  const statTrend = useMemo(() => {
    if (trend.length === 0 || trend.every((t) => t.totale === 0)) return null;
    const caro = trend.reduce((a, b) => (b.totale > a.totale ? b : a));
    const media = trend.reduce((s, t) => s + t.totale, 0) / trend.length;
    return { caro, media, ultimo: trend[trend.length - 1] };
  }, [trend]);

  // Il personale è proiettato solo fino a +EMPLOYEE_PROJECTION_MONTHS mesi:
  // oltre, un mese "leggero" non significa meno costi ma fine della proiezione.
  const horizonEnd = endOfMonth(addMonths(new Date(), EMPLOYEE_PROJECTION_MONTHS));
  const oltreOrizzonte = periodRange(month, mode).end > horizonEnd;

  const vaiAlleSpeseSenzaScadenza = () => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("tab", "spese-variabili");
      next.set("preset", "unscheduled");
      return next;
    });
  };

  const vaiAlleSpese = (tab: "spese-fisse" | "spese-variabili", altro: Record<string, string> = {}) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("tab", tab);
      for (const [k, v] of Object.entries(altro)) next.set(k, v);
      return next;
    });
  };

  const nuovo = puoModificareCosti(permissions)
    ? { etichetta: tr("Nuovo costo"), breve: tr("Nuovo"), onClick: () => vaiAlleSpese("spese-variabili", { nuovo: "1" }) }
    : undefined;
  const maxVoce = voci.length > 0 ? voci[0].totale : 0;
  const drill = drillVoce ? voci.find((v) => v.nome === drillVoce) ?? null : null;
  const labelPeriodo = periodLabel(month, mode);

  if(data.isError)return <div role="alert" className="rounded-xl border p-4">{tr("Costi incompleti. Verifica le fonti prima di usare i totali.")} <button type="button" className="underline" onClick={()=>data.refetchAll()}>{tr("Riprova")}</button></div>;

  if (data.isLoading) {
    return (
      <>
        <Skeleton className="h-[50px] w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </>
    );
  }

  const periodo = (
    <>
      {data.riepilogoParziale && <p role="status" className="text-sm text-muted-foreground">{tr("Totali parziali. Sono incluse solo le voci di costo che puoi consultare.")}</p>}
      <MonthPicker
        month={month}
        mode={mode}
        onChange={(m) => {
          setDrillVoce(null);
          onMonthChange(m);
        }}
      />
      {/* Ampiezza del periodo: da telefono solo il mese. */}
      <VisteElenco
        label={tr("Periodo")}
        className="max-sm:hidden"
        valore={mode}
        onCambia={(m) => {
          setDrillVoce(null);
          setMode(m);
        }}
        viste={MODE_OPTIONS.map((o) => ({ id: o.id, nome: tr(o.label) }))}
      />
    </>
  );

  return (
    <>
      {telefono ? (
        <>
          <ComandiPagina filtri={periodo} nuovo={nuovo} />
          <KpiMobili
            voci={[
              { label: tr("Totale {labelPeriodo}", { labelPeriodo }), valore: formatCurrency(totalePeriodo), tono: "text-[color:var(--blu)]" },
              { label: tr("Spese registrate"), valore: formatCurrency(registrati), tono: "text-[color:var(--blu)]" },
              { label: tr("Personale stimato"), valore: data.personaleIncluso ? formatCurrency(personaleStimato) : tr("Escluso"), tono: "text-[color:var(--blu)]" },
              ...(altriModuli !== 0 ? [{ label: tr("Altri moduli"), valore: formatCurrency(altriModuli), tono: "text-[color:var(--blu)]" }] : []),
            ]}
          />
        </>
      ) : (
        <>
        <ComandiPagina nuovo={nuovo} />
        <>
        {/* Fino a 1280: il periodo sta accanto al titolo, così i numeri tengono tutta la larghezza. */}
        {stretto && <ComandiPagina filtri={periodo} />}
        <OperationalSummary label={tr("Panoramica")} title={tr("Riepilogo")} icon={Wallet} destra={stretto ? undefined : periodo}>
          <OperationalSummaryMetric
            label={tr("Totale {labelPeriodo}", { labelPeriodo })}
            value={<>{formatEuroRiquadro(totalePeriodo)}{totalePrec > 0 && <PillolaVariazione pct={((totalePeriodo - totalePrec) / totalePrec) * 100} piuEMeglio={false} titolo={tr("Rispetto al periodo prima")} className="ml-1.5 align-middle" />}</>}
            hint={tr("{n} categorie · prima {importo}", { n: voci.length, importo: formatCurrency(totalePrec) })}
            tone="blue"
          />
          <OperationalSummaryMetric label={tr("Spese")} value={formatEuroRiquadro(registrati)} hint={`${tr("Spese registrate")} · ${tr("Per scadenza · IVA esclusa")}`} tone="blue" />
          <OperationalSummaryMetric
            label={tr("Personale")}
            value={data.personaleIncluso ? formatEuroRiquadro(personaleStimato) : "—"}
            hint={data.personaleIncluso ? `${tr("Personale stimato")} · ${tr("Lordo e oneri · esclusi straordinari")}` : tr("Escluso dai totali per il tuo profilo")}
            tone="blue"
          />
          {altriModuli !== 0 && <OperationalSummaryMetric label={tr("Altri moduli")} value={formatEuroRiquadro(altriModuli)} hint={tr("Nel totale anche costi da altri moduli")} tone="blue" />}
          <ResiduoTesoreria dal={format(periodRange(month,mode).start,"yyyy-MM-dd")} al={format(periodRange(month,mode).end,"yyyy-MM-dd")} />
          {senzaScadenza.count > 0 && (
            <OperationalSummaryMetric
              label={tr("Senza scadenza")}
              value={senzaScadenza.count}
              hint={tr("{count} costi senza scadenza · {totale}", { count: String(senzaScadenza.count), totale: formatCurrency(senzaScadenza.totale) }) + " " + tr("→ dai una data")}
              tone="orange"
              onClick={vaiAlleSpeseSenzaScadenza}
            />
          )}
        </OperationalSummary>
        </>
        </>
      )}
      {oltreOrizzonte && (
        <p className="text-xs text-muted-foreground max-sm:hidden">{tr("Stipendi proiettati fino a {EMPLOYEE_PROJECTION_MONTHS} mesi da oggi.", { EMPLOYEE_PROJECTION_MONTHS: String(EMPLOYEE_PROJECTION_MONTHS ?? "") })}</p>
      )}

      <div className="grid gap-3 lg:grid-cols-5">
        {/* Dove vanno i soldi: prima di che natura sono, poi voce per voce. */}
        <Card className="lg:col-span-3 max-sm:rounded-lg">
          <CardHeader className="p-3 pb-2 sm:p-4 sm:pb-2">
            <CardTitle className="text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">
              {drill ? (
                <span className="flex items-center gap-2">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    onClick={() => setDrillVoce(null)}
                    aria-label={tr("Torna alla ripartizione")}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  {drill.nome} · {formatCurrency(drill.totale)}
                </span>
              ) : (
                tr("Dove vanno i soldi")
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 p-3 pt-0 sm:p-4 sm:pt-0">
            {!drill && totalePeriodo > 0 && (
              <NaturaCosti nature={nature} totale={totalePeriodo} onApri={(n) => vaiAlleSpese(n === "fissi" ? "spese-fisse" : "spese-variabili")} />
            )}
            {voci.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground max-sm:py-3 max-sm:text-xs">
                {tr("Nessun costo con scadenza in questo periodo.")}
              </p>
            ) : drill ? (
              <div className="max-h-[420px] overflow-y-auto pr-1">
                {drill.costs.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center gap-3 border-b py-2 last:border-0 max-sm:gap-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground max-sm:text-[13px]">{c.name}</p>
                      <p className="truncate text-xs text-muted-foreground max-sm:text-[11px]">
                        {[
                          c.supplierName,
                          c.order?.order_code,
                          parseDue(c.due_date)
                            ? format(parseDue(c.due_date)!, mode === "mese" ? "d MMM" : "d MMM yyyy", { locale: dateFnsCampo() })
                            : tr("senza scadenza"),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <Badge
                      variant={c.is_paid ? "secondary" : "outline"}
                      className={cn("shrink-0 text-[11px] max-sm:hidden", !c.is_paid && "border-sky-300 text-sky-700")}
                    >
                      {c.id.startsWith(COST_ID_PREFIX.EMPLOYEE_SALARY) ? tr("Stima") : c.is_paid ? tr("Pagato") : tr("Da pagare")}
                    </Badge>
                    <span className={cn("w-24 shrink-0 text-right text-sm font-semibold tabular-nums max-sm:w-auto max-sm:text-[13px]", c.is_paid && "max-sm:text-emerald-700 dark:text-emerald-400")}>
                      {formatCurrency(Number(c.amount))}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              // 14/11/2026: la ciambella delle voci accanto all'elenco (da computer).
              <div className="grid items-start gap-4 sm:grid-cols-[150px_minmax(0,1fr)]">
              <div className="max-sm:hidden sm:sticky sm:top-2">
                <Ciambella
                  titolo={tr("Dove vanno i soldi")}
                  legenda={false}
                  massimo={VOCE_COLORS.length}
                  fette={voci.map((v, idx) => ({ nome: v.nome, valore: v.totale, colore: VOCE_COLORS[idx % VOCE_COLORS.length] }))}
                  onFetta={(nome) => setDrillVoce(nome)}
                />
              </div>
              <div>
                {voci.map((v, idx) => {
                  const pct = totalePeriodo > 0 ? (v.totale / totalePeriodo) * 100 : 0;
                  const barPct = maxVoce > 0 ? (v.totale / maxVoce) * 100 : 0;
                  const color = VOCE_COLORS[idx % VOCE_COLORS.length];
                  return (
                    <button
                      key={v.nome}
                      type="button"
                      onClick={() => setDrillVoce(v.nome)}
                      className="tap-compact grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md px-1 py-1.5 text-left text-sm transition-colors hover:bg-muted/50 sm:grid-cols-[minmax(0,11rem)_minmax(3rem,1fr)_4.5rem_6.5rem_2.5rem]"
                    >
                      <span className="flex min-w-0 items-center gap-2 max-sm:text-[13px]">
                        <span className="size-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
                        <span className="truncate font-medium" title={v.nome}>{v.nome}</span>
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-muted max-sm:order-last max-sm:col-span-2">
                        <span className="block h-full rounded-full" style={{ width: `${Math.max(barPct, 2)}%`, backgroundColor: color }} />
                      </span>
                      <span className="text-right text-xs text-muted-foreground max-sm:hidden">
                        {(v.count === 1 ? tr("{n} costo", { n: v.count }) : tr("{n} costi", { n: v.count }))}
                      </span>
                      <span className="text-right font-semibold tabular-nums max-sm:text-[13px]">{formatCurrency(v.totale)}</span>
                      <span className="text-right text-xs tabular-nums text-muted-foreground max-sm:hidden">{pct >= 0.5 ? `${pct.toFixed(0)}%` : "<1%"}</span>
                    </button>
                  );
                })}
              </div>
              </div>
            )}
          </CardContent>
        </Card>

        <ProssimiPagamenti
          daPagare={daPagare}
          onScaduti={(tipo) => vaiAlleSpese(tipo === "fixed" ? "spese-fisse" : "spese-variabili", { preset: "in_ritardo" })}
          onCosto={(c) => vaiAlleSpese(c.cost_type === "fixed" ? "spese-fisse" : "spese-variabili", { costo: c.id })}
        />

        {/* Trend 12 mesi — cliccabile: un click su un mese ci naviga sopra.
            Mobile no: analisi da scrivania, il mese si cambia in cima. */}
        <Card className="lg:col-span-5 max-sm:hidden">
          <CardHeader className="flex-row flex-wrap items-baseline justify-between gap-x-6 gap-y-1 space-y-0 p-4 pb-2">
            <CardTitle className="text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">{tr("Andamento — ultimi 12 mesi")}</CardTitle>
            {statTrend && (
              <p className="flex flex-wrap items-center gap-x-5 text-xs text-muted-foreground">
                <span>{tr("Mese più caro")} <strong className="font-semibold text-foreground">{formatCurrencyCompact(statTrend.caro.totale)}</strong> · {statTrend.caro.label}</span>
                <span>{tr("Media")} <strong className="font-semibold text-foreground">{formatCurrencyCompact(statTrend.media)}</strong> {tr("al mese")}</span>
                <span className="inline-flex items-center gap-1">
                  {tr("Ultimo mese")} <strong className="font-semibold text-foreground">{formatCurrencyCompact(statTrend.ultimo.totale)}</strong>
                  <PillolaVariazione pct={statTrend.media > 0 ? ((statTrend.ultimo.totale - statTrend.media) / statTrend.media) * 100 : null} piuEMeglio={false} titolo={tr("Rispetto alla media dei 12 mesi")} />
                  {tr("contro la media")}
                </span>
              </p>
            )}
          </CardHeader>
          <CardContent className="p-4 pt-0">
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={trend}
                  margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
                  barCategoryGap="22%"
                  onClick={(state) => {
                    const idx = (state as { activeTooltipIndex?: number } | null)?.activeTooltipIndex;
                    if (typeof idx === "number" && trend[idx]) {
                      setDrillVoce(null);
                      onMonthChange(startOfMonth(trend[idx].date));
                    }
                  }}
                  className="cursor-pointer"
                >
                  {defsGrafico(idTrend, { personale: COLORI_GRAFICO.arancio, altro: "hsl(var(--chart-4))", totale: COLORI_GRAFICO.blu })}
                  <CartesianGrid fill={`url(#${idTrend}-punti)`} strokeDasharray="4 6" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={TESTO_ASSE} axisLine={false} tickLine={false} tickMargin={6} />
                  <YAxis tick={TESTO_ASSE} axisLine={false} tickLine={false} width={56} tickFormatter={euroAsse} />
                  <RechartsTooltip
                    cursor={{ fill: "hsl(var(--muted))", fillOpacity: 0.5 }}
                    content={(p) => (
                      <TooltipScheda
                        active={p.active}
                        payload={(p.payload ?? []).map((x) => ({
                          ...x,
                          name: x.dataKey === "personale" ? tr("Personale") : x.dataKey === "altro" ? tr("Altri costi") : tr("Totale"),
                          color: x.dataKey === "personale" ? COLORI_GRAFICO.arancio : x.dataKey === "altro" ? "hsl(var(--muted-foreground))" : COLORI_GRAFICO.blu,
                        })) as never}
                        label={String(p.label ?? "")}
                      />
                    )}
                  />
                  <Bar dataKey="personale" stackId="tot" fill={`url(#${idTrend}-barra-personale)`} name="personale" isAnimationActive={!fermoTrend} animationDuration={700}>
                    {trend.map((t, i) => (
                      <Cell key={i} fillOpacity={t.inPeriodo ? 1 : 0.55} />
                    ))}
                  </Bar>
                  <Bar dataKey="altro" stackId="tot" fill={`url(#${idTrend}-barra-altro)`} name="altro" radius={[4, 4, 0, 0]} isAnimationActive={!fermoTrend} animationDuration={700} animationBegin={120}>
                    {trend.map((t, i) => (
                      <Cell key={i} fillOpacity={t.inPeriodo ? 1 : 0.55} />
                    ))}
                  </Bar>
                  <Line
                    type="monotone"
                    dataKey="totale"
                    name="totale"
                    stroke={COLORI_GRAFICO.blu}
                    strokeWidth={2.5}
                    filter={`url(#${idTrend}-ombra)`}
                    dot={false}
                    activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--background))", fill: COLORI_GRAFICO.blu }}
                    isAnimationActive={!fermoTrend}
                    animationDuration={900}
                    animationBegin={250}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: COLORI_GRAFICO.arancio }} /> {tr("Personale")}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-muted-foreground" /> {tr("Altri costi")}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 rounded-full" style={{ background: COLORI_GRAFICO.blu }} /> {tr("Totale")}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}

const NATURE: { id: NaturaCosto; nome: string; barra: string; punto: string }[] = [
  { id: "fissi", nome: "Fissi", barra: "bg-primary", punto: "bg-primary" },
  { id: "variabili", nome: "Variabili", barra: "bg-sky-400", punto: "bg-sky-400" },
  { id: "commessa", nome: "Di commessa", barra: "bg-orange-500", punto: "bg-orange-500" },
];

/** Fissi, variabili e di commessa in una barra sola. Un clic apre le spese di quel tipo. */
function NaturaCosti({ nature, totale, onApri }: {
  nature: Record<NaturaCosto, { totale: number; count: number }>;
  totale: number;
  onApri: (natura: NaturaCosto) => void;
}) {
  const t = useT();
  return (
    <div className="border-b pb-2">
      <div aria-hidden className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-muted">
        {NATURE.map((n) => nature[n.id].totale > 0 && (
          <span key={n.id} className={n.barra} style={{ width: `${(nature[n.id].totale * 100) / totale}%` }} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
        {NATURE.map((n) => (
          <button key={n.id} type="button" onClick={() => onApri(n.id)} className="tap-compact inline-flex items-center gap-1.5 text-xs hover:underline">
            <span aria-hidden className={cn("size-2 rounded-full", n.punto)} />
            <span className="text-muted-foreground">{t(n.nome)}</span>
            <strong className="font-semibold tabular-nums">{formatCurrency(nature[n.id].totale)}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Le rate aperte per costo, con lo stesso residuo dello Scadenzario e della scheda fornitore. */
function useRateAperte(companyId?: string) {
  return useQuery({
    queryKey: ["costi-rate-aperte", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const [rate, residui] = await Promise.all([
        loadCatalogPages<{ id: string; company_cost_id: string; scadenza: string; importo: number | null }>((from, to) =>
          supabase.from("rate_fornitori").select("id, company_cost_id, scadenza, importo").eq("company_id", companyId!)
            .not("stato", "in", "(pagata,stornata)").order("id").range(from, to)),
        loadCatalogPages<{ id: string; residuo: number | null }>((from, to) =>
          supabase.rpc("scadenzario_rate_fornitori", { p_company_id: companyId! }).select("id, residuo").order("id").range(from, to)),
      ]);
      const resto = new Map(residui.map((r) => [r.id, r.residuo]));
      const perCosto = new Map<string, RataAperta[]>();
      for (const r of rate) {
        const residuo = resto.get(r.id);
        const lista = perCosto.get(r.company_cost_id) ?? [];
        lista.push({ id: r.id, scadenza: r.scadenza, residuo: residuo == null ? null : Number(residuo) });
        perCosto.set(r.company_cost_id, lista);
      }
      return perCosto;
    },
  });
}

const lordo = (c: DaPagare): number | null =>
  c.daPagare !== undefined ? c.daPagare
    : calculateGrossFromNet(Number(c.amount) || 0, Number(c.vat_rate ?? (c as { supplier?: { vat_rate?: number | null } | null }).supplier?.vat_rate ?? 0) || 0).grossAmount;
/** Un importo che non si può leggere è «—», e la somma a cui manca una parte pure. */
const euro = (n: number | null) => (n === null ? "—" : formatCurrency(n));
const somma = (lista: DaPagare[]) => lista.reduce<number | null>((n, c) => { const v = lordo(c); return n === null || v === null ? null : n + v; }, 0);

/** Cosa c'è da pagare: prima quanto è già scaduto, poi le prossime scadenze in ordine di data. */
function ProssimiPagamenti({ daPagare, onScaduti, onCosto }: {
  daPagare: ReturnType<typeof costiDaPagare>;
  onScaduti: (tipo: "fixed" | "variable") => void;
  onCosto: (c: UnifiedCost) => void;
}) {
  const t = useT();
  const righe = daPagare.prossimi.slice(0, 7);
  return (
    <Card className="lg:col-span-2 max-sm:rounded-lg">
      <CardHeader className="flex-row items-baseline justify-between gap-3 space-y-0 p-3 pb-2 sm:p-4 sm:pb-2">
        <CardTitle className="text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">{t("Cosa devi pagare")}</CardTitle>
        <span className="text-xs text-muted-foreground">{t("IVA inclusa")}</span>
      </CardHeader>
      <CardContent className="p-3 pt-0 sm:p-4 sm:pt-0">
        {(["fixed", "variable"] as const).map((tipo) => {
          const lista = daPagare.scaduti.filter((c) => c.cost_type === tipo);
          if (lista.length === 0) return null;
          return (
            <button key={tipo} type="button" onClick={() => onScaduti(tipo)} className="tap-compact flex w-full items-center gap-2 border-b py-2 text-left text-sm text-orange-700 hover:underline dark:text-orange-300">
              <span className="min-w-0 flex-1 truncate font-medium">
                {tipo === "fixed" ? t("Spese fisse scadute") : t("Spese variabili scadute")} · {lista.length}
              </span>
              <strong className="shrink-0 tabular-nums">{euro(somma(lista))}</strong>
              <ArrowRight aria-hidden className="size-3.5 shrink-0" />
            </button>
          );
        })}
        {righe.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground max-sm:py-3 max-sm:text-xs">{t("Nessuna scadenza in arrivo.")}</p>
        ) : (
          <ul className="divide-y">
            {righe.map((c) => {
              const dentro = (
                <>
                  <span className="w-12 shrink-0 text-xs tabular-nums text-muted-foreground">{format(parseDue(c.due_date)!, "d MMM", { locale: dateFnsCampo() })}</span>
                  <span className="min-w-0 flex-1 truncate" title={[c.name, c.supplierName, c.order?.order_code].filter(Boolean).join(" · ")}>
                    {c.name}
                    {(c.supplierName || c.order?.order_code) && <span className="text-muted-foreground"> · {c.supplierName || c.order?.order_code}</span>}
                  </span>
                  <strong className="shrink-0 font-semibold tabular-nums">{euro(lordo(c))}</strong>
                </>
              );
              const riga = "tap-compact flex w-full items-center gap-2 py-2 text-left text-sm";
              // Un costo che nasce in commessa si apre là; uno registrato a mano apre la sua scheda.
              return (
                <li key={c.chiave ?? c.id}>
                  {!c.isFromOrder ? <button type="button" onClick={() => onCosto(c)} className={cn(riga, "hover:text-primary")}>{dentro}</button>
                    : c.order ? <Link to={`/azienda/ordini/${c.order.id}`} className={cn(riga, "hover:text-primary")}>{dentro}</Link>
                    : <div className={riga}>{dentro}</div>}
                </li>
              );
            })}
          </ul>
        )}
        {daPagare.prossimi.length > righe.length && (
          <p className="border-t pt-2 text-xs text-muted-foreground">{t("e altre {n} più avanti", { n: daPagare.prossimi.length - righe.length })}</p>
        )}
      </CardContent>
    </Card>
  );
}

export default CostsOverviewTab;
