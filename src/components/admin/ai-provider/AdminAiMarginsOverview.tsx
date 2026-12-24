// SuperAdmin AI economics dashboard — costi REALI OpenRouter vs fatturato vs margine.
// Tutti i dati vengono dall'RPC `get_ai_economics_dashboard` che aggrega:
//   • KPI globali (con confronto periodo precedente)
//   • Breakdown per provider (OpenAI/Anthropic/Google/Mistral/...)
//   • Breakdown per modello (top 20)
//   • Top 10 aziende
//   • Breakdown per task
//   • Trend giornaliero ultimi 30gg
//   • Render economics (sistema separato)
//   • Data quality (% costi reali vs stimati)

import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { escapeCsvCell } from "@/lib/csvExport";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { AlertTriangle, Banknote, CheckCircle2, Download, Image as ImageIcon, Loader2, RefreshCw, Wallet } from "lucide-react";
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip as ChartTooltip, CartesianGrid, Legend } from "recharts";
import { format } from "date-fns";
import { it } from "date-fns/locale";

import { useIsMobile } from "@/hooks/use-mobile";
type Period = "oggi" | "settimana" | "mese" | "anno" | "all";

interface KPI {
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
  margin_pct: number;
  n_calls: number;
  n_companies: number;
  tokens_total: number;
  avg_cost_per_call_eur: number;
}

interface KpiPrev {
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
  n_calls: number;
}

interface ProviderRow {
  provider: string;
  n_calls: number;
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
  margin_pct: number;
  tokens_total: number;
  avg_markup_x: number;
}

interface ModelRow {
  model_used: string;
  provider: string;
  n_calls: number;
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
  margin_pct: number;
  avg_markup_x: number;
  avg_cost_per_call_usd: number;
  avg_tokens: number;
}

interface CompanyRow {
  company_id: string;
  company_name: string;
  n_calls: number;
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
  margin_pct: number;
}

interface TaskRow {
  task_kind: string;
  display_label: string;
  n_calls: number;
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
  margin_pct: number;
}

interface DailyRow {
  day: string;
  n_calls: number;
  cost_real_eur: number;
  cost_billed_eur: number;
  margin_eur: number;
}

interface RenderStats {
  n_renders: number;
  cost_real_eur: number;
  cost_billed_eur: number;
  revenue_eur: number;        // cash effettivo da consume
  margin_eur: number;
  margin_pct: number;
  topup_eur: number;
  note?: string;
}

interface TopupStats {
  n_topups: number;
  topup_eur: number;
  n_bonus: number;
  bonus_eur: number;
  n_companies: number;
}

interface CoverageStats {
  centralized: number;
  direct: number;
  pct_centralized: number;
}

interface DataQuality {
  n_calls_total: number;
  n_calls_real_cost: number;
  n_calls_estimated: number;
  pct_real: number;
}

interface DashboardData {
  period: Period;
  since: string;
  now: string;
  kpi: KPI;
  kpi_prev: KpiPrev;
  by_provider: ProviderRow[];
  by_model: ModelRow[];
  by_company: CompanyRow[];
  by_task: TaskRow[];
  daily_trend: DailyRow[];
  render: RenderStats;
  topup: TopupStats;
  coverage: CoverageStats;
  data_quality: DataQuality;
  usd_eur_rate: number;
  is_super_admin: boolean;
}

const PERIOD_LABELS: Record<Period, string> = {
  oggi: "Oggi",
  settimana: "7 giorni",
  mese: "30 giorni",
  anno: "12 mesi",
  all: "Sempre",
};

/**
 * Formattazione EUR con precisione adattiva:
 *  - €0 → "€0,00"
 *  - €0.0001 → "€0,0001" (4 decimali)
 *  - €0.50 → "€0,50" (2 decimali)
 *  - €1234.56 → "€1.234,56"
 * Risolve il problema "€0.00" che nascondeva micro-costi.
 */
const fmtEur = (v: number, forceDecimals?: number) => {
  let decimals = forceDecimals ?? 2;
  if (forceDecimals === undefined) {
    if (v === 0) decimals = 2;
    else if (Math.abs(v) < 0.01) decimals = 6;
    else if (Math.abs(v) < 1) decimals = 4;
    else if (Math.abs(v) < 100) decimals = 2;
    else decimals = 0;
  }
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals, useGrouping: "always" }).format(v);
};

const fmtNum = (v: number) =>
  new Intl.NumberFormat("it-IT").format(v);

const fmtPct = (v: number) =>
  `${v.toFixed(1)}%`;

/** Esporta dati come CSV (separatore ; per Excel italiano) */
function downloadCsv(filename: string, rows: Array<Record<string, unknown>>) {
  if (rows.length === 0) return;
  const headers = Object.keys(rows[0]);
  const escape = (v: unknown) => escapeCsvCell(v as string | number | null | undefined, ";");
  const csv = [
    headers.join(";"),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(";")),
  ].join("\n");
  const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/** Calcola variazione % rispetto al periodo precedente */
function calcDelta(current: number, previous: number): { pct: number; sign: "up" | "down" | "flat" } {
  if (previous === 0) return { pct: current > 0 ? 100 : 0, sign: current > 0 ? "up" : "flat" };
  const pct = ((current - previous) / previous) * 100;
  return {
    pct: Math.abs(pct),
    sign: pct > 0.5 ? "up" : pct < -0.5 ? "down" : "flat",
  };
}

export function AdminAiMarginsOverview() {
  const isMobile = useIsMobile();
  const [period, setPeriod] = useState<Period>("mese");
  const [per, setPer] = useState<Per>("provider");

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-ai-economics", period],
    refetchInterval: 60_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any).rpc("get_ai_economics_dashboard", {
        p_period: period,
        p_company_id: null,
      });
      if (error) throw error;
      return data as DashboardData;
    },
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !data) {
    return <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">Errore caricamento: {String((error as Error)?.message ?? "dati non disponibili")}</p>;
  }

  const k = data.kpi;
  const kp = data.kpi_prev;
  const dq = data.data_quality;

  const deltaCost = calcDelta(k.cost_real_eur, kp.cost_real_eur);
  const deltaRevenue = calcDelta(k.cost_billed_eur, kp.cost_billed_eur);
  const deltaMargin = calcDelta(k.margin_eur, kp.margin_eur);
  const deltaCalls = calcDelta(k.n_calls, kp.n_calls);

  // Trend chart data
  const chartData = (data.daily_trend ?? []).map((d) => ({
    day: format(new Date(d.day), "dd/MM", { locale: it }),
    "Costo reale": Number(d.cost_real_eur),
    "Fatturato": Number(d.cost_billed_eur),
    "Margine": Number(d.margin_eur),
  }));

  const esporta = () => {
    const today = new Date().toISOString().slice(0, 10);
    const allRows = [
      ...((data.by_provider ?? []).map((r) => ({ tipo: "provider", chiave: r.provider, ...r }))),
      ...((data.by_model ?? []).map((r) => ({ tipo: "modello", chiave: r.model_used, ...r }))),
      ...((data.by_company ?? []).map((r) => ({ tipo: "azienda", chiave: r.company_name, ...r }))),
      ...((data.by_task ?? []).map((r) => ({ tipo: "task", chiave: r.display_label, ...r }))),
    ];
    downloadCsv(`ai-economics-${period}-${today}.csv`, allRows);
  };
  const r = data.render;
  const tu = data.topup;

  return (
    <>
      <BarraElenco label="Periodo dei margini AI" destra={!isMobile && (
        <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={esporta} disabled={!k.n_calls}><Download />Esporta CSV</Button>
      )}>
        <VisteElenco label="Periodo" valore={period} onCambia={setPeriod} viste={(Object.keys(PERIOD_LABELS) as Period[]).map((p) => ({ id: p, nome: PERIOD_LABELS[p] }))} />
        <Button size="icon" variant="outline" onClick={() => refetch()} disabled={isFetching} className="h-8 w-8 shrink-0" title="Aggiorna" aria-label="Aggiorna i margini AI">
          <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
        </Button>
        <span className="text-xs text-muted-foreground max-sm:hidden" title="Costi reali OpenRouter (intestazione x-or-cost) contro fatturato alle aziende">Tasso USD→EUR: {data.usd_eur_rate.toFixed(2)}</span>
      </BarraElenco>

      {data.coverage && (data.coverage.centralized + data.coverage.direct) > 0 && data.coverage.pct_centralized < 80 && (
        <Avviso grave titolo={`Cost leakage: solo ${data.coverage.pct_centralized}% delle chiamate AI passa dal sistema centralizzato.`}>
          {data.coverage.direct} chiamate non sono tracciate via <code>ai-provider</code>. I numeri di costo reale sono <strong>incompleti</strong> — wrappare le edge functions dirette (kb-ingest, parse-rapportino, ai-genera-preventivo-v2, ecc.).
        </Avviso>
      )}
      {dq.n_calls_total > 0 && dq.pct_real < 95 && (
        <Avviso titolo={`Solo ${dq.pct_real}% delle chiamate ha costo reale da OpenRouter.`}>
          {dq.n_calls_estimated} chiamate hanno costo stimato (header <code>x-or-cost</code> assente). I numeri di costo reale potrebbero essere imprecisi.
        </Avviso>
      )}
      {dq.n_calls_total > 0 && dq.pct_real >= 95 && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground"><CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />{dq.pct_real}% delle chiamate ha costo reale da OpenRouter — dati affidabili</p>
      )}

      <NumeriPagina titolo="Costi e margini AI" icona={Wallet} numeri={[
        { nome: "Costo OpenRouter", valore: fmtEur(k.cost_real_eur), variazione: variazione(deltaCost), dettaglio: `${fmtNum(k.n_calls)} chiamate` },
        { nome: "Fatturato aziende", valore: fmtEur(k.cost_billed_eur), variazione: variazione(deltaRevenue), dettaglio: `${fmtNum(k.n_companies)} aziende` },
        { nome: "Margine netto", valore: fmtEur(k.margin_eur), variazione: variazione(deltaMargin), dettaglio: `${fmtPct(k.margin_pct)} margine`, tono: k.margin_eur < 0 ? "critico" : undefined },
        { nome: "Costo medio per chiamata", valore: fmtEur(k.avg_cost_per_call_eur), dettaglio: `${fmtNum(k.tokens_total)} token` },
        { nome: "Chiamate", valore: fmtNum(k.n_calls), variazione: variazione(deltaCalls) },
      ]} />
      {/* I render hanno un conto a parte (gpt-image-1, Gemini Flash QA). */}
      {r && r.n_renders > 0 && (
        <NumeriPagina titolo="Render AI" icona={ImageIcon} numeri={[
          { nome: "Fatti", valore: fmtNum(r.n_renders) },
          { nome: "Costo OpenAI", valore: fmtEur(r.cost_real_eur) },
          { nome: "Fatturato crediti", valore: fmtEur(r.cost_billed_eur) },
          { nome: "Margine", valore: fmtEur(r.margin_eur), dettaglio: fmtPct(r.margin_pct), tono: r.margin_eur < 0 ? "critico" : undefined },
          { nome: "Cassa riconosciuta", valore: fmtEur(r.revenue_eur), dettaglio: "dal consumo dei crediti" },
        ]} />
      )}
      {tu && (tu.n_topups > 0 || tu.n_bonus > 0) && (
        <NumeriPagina titolo="Crediti AI" icona={Banknote} numeri={[
          { nome: "Ricariche", valore: fmtNum(tu.n_topups), dettaglio: `${tu.n_companies} aziende` },
          { nome: "Ricaricato", valore: fmtEur(tu.topup_eur) },
          { nome: "Bonus dati", valore: fmtNum(tu.n_bonus) },
          { nome: "Valore dei bonus", valore: fmtEur(tu.bonus_eur), dettaglio: "costo per noi" },
        ]} />
      )}

      {chartData.length > 0 && (
        <Card><CardContent className="p-3">
          <h2 className="mb-2 text-sm font-semibold">Andamento giornaliero, ultimi 30 giorni</h2>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v) => `€${v}`} />
                <ChartTooltip
                  formatter={(v: number) => fmtEur(v)}
                  contentStyle={{ fontSize: 12 }}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="Costo reale" stroke="#94a3b8" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="Fatturato" stroke="#10b981" strokeWidth={2} dot={false} />
                <Line type="monotone" dataKey="Margine" stroke="hsl(var(--primary))" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </CardContent></Card>
      )}

      {k.n_calls === 0 ? (
        <Card><CardContent className="p-0"><StatoVuoto icona={Wallet} titolo="Nessuna chiamata AI nel periodo selezionato." testo="I dati appariranno automaticamente man mano che l'AI viene usata." /></CardContent></Card>
      ) : (
        <Card className="overflow-hidden"><CardContent className="p-0">
          <div className="border-b p-2"><VisteElenco label="Raggruppa per" valore={per} onCambia={setPer} viste={[{ id: "provider", nome: "Provider" }, { id: "model", nome: "Modelli" }, { id: "company", nome: "Aziende" }, { id: "task", nome: "Compiti" }]} /></div>
          <TabellaMargini righe={
            per === "provider" ? (data.by_provider ?? []).map((x) => ({ ...x, id: x.provider, nome: x.provider }))
            : per === "model" ? (data.by_model ?? []).map((x) => ({ ...x, id: x.model_used, nome: x.model_used, sotto: x.provider }))
            : per === "company" ? (data.by_company ?? []).map((x) => ({ ...x, id: x.company_id, nome: x.company_name }))
            : (data.by_task ?? []).map((x) => ({ ...x, id: x.task_kind, nome: x.display_label, sotto: x.task_kind }))
          } per={per} />
        </CardContent></Card>
      )}
    </>
  );
}

type Per = "provider" | "model" | "company" | "task";
const NOMI: Record<Per, { riga: string; sotto?: string; vuoto: string }> = {
  provider: { riga: "Provider", vuoto: "Nessun provider attivo nel periodo." },
  model: { riga: "Modello", sotto: "Provider", vuoto: "Nessun modello usato nel periodo." },
  company: { riga: "Azienda", vuoto: "Nessuna azienda ha consumato AI nel periodo." },
  task: { riga: "Compito", sotto: "Codice", vuoto: "Nessun task attivo nel periodo." },
};
interface RigaMargini {
  id: string; nome: string; sotto?: string; n_calls: number; cost_real_eur: number; cost_billed_eur: number; margin_eur: number; margin_pct: number;
  avg_markup_x?: number; avg_cost_per_call_usd?: number;
}

/** La stessa tabella per provider, modelli, aziende e compiti: cambiano solo la prima colonna e il markup. */
function TabellaMargini({ righe, per }: { righe: RigaMargini[]; per: Per }) {
  const { riga, sotto, vuoto } = NOMI[per];
  if (!righe.length) return <p className="p-6 text-center text-sm text-muted-foreground">{vuoto}</p>;
  const conMarkup = per === "provider" || per === "model";
  return (
    <Table>
      <TableHeader>
        <TableRow className="whitespace-nowrap">
          <TableHead>{riga}</TableHead>
          {sotto && <TableHead>{sotto}</TableHead>}
          <TableHead className="text-right">Chiamate</TableHead>
          {per === "model" && <TableHead className="text-right">$ per chiamata</TableHead>}
          <TableHead className="text-right">Costo reale</TableHead>
          <TableHead className="text-right">Fatturato</TableHead>
          <TableHead className="text-right">Margine</TableHead>
          <TableHead className="text-right">Margine %</TableHead>
          {conMarkup && <TableHead className="text-right">Markup effettivo</TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {righe.map((x) => (
          <TableRow key={x.id} className="whitespace-nowrap">
            <TableCell className="max-w-72 truncate font-medium" title={x.nome}>{x.nome}</TableCell>
            {sotto && <TableCell className="max-w-48 truncate text-muted-foreground" title={x.sotto}>{x.sotto}</TableCell>}
            <TableCell className="text-right tabular-nums">{fmtNum(x.n_calls)}</TableCell>
            {per === "model" && <TableCell className="text-right tabular-nums">${(x.avg_cost_per_call_usd ?? 0).toFixed(6)}</TableCell>}
            <TableCell className="text-right tabular-nums">{fmtEur(x.cost_real_eur)}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtEur(x.cost_billed_eur)}</TableCell>
            <TableCell className={cn("text-right font-medium tabular-nums", x.margin_eur < 0 ? "text-destructive" : "text-emerald-700 dark:text-emerald-400")}>{fmtEur(x.margin_eur)}</TableCell>
            <TableCell className="text-right tabular-nums">{fmtPct(x.margin_pct)}</TableCell>
            {conMarkup && <TableCell className={cn("text-right tabular-nums", (x.avg_markup_x ?? 0) < 2 && "font-medium text-orange-700 dark:text-orange-300")}>×{(x.avg_markup_x ?? 0).toFixed(1)}</TableCell>}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

const variazione = (d: ReturnType<typeof calcDelta>) => (d.sign === "flat" ? undefined : { testo: `${d.sign === "up" ? "+" : "-"}${d.pct.toFixed(0)}%`, su: d.sign === "up" });

function Avviso({ titolo, grave, children }: { titolo: string; grave?: boolean; children: ReactNode }) {
  return (
    <p role="status" className={cn("flex items-start gap-2 rounded-xl border px-3 py-2 text-sm", grave
      ? "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
      : "border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300")}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
      <span><b className="font-semibold">{titolo}</b> {children}</span>
    </p>
  );
}
