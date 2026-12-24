/**
 * Prove modelli: in cima il traffico vero del router (`ProveModelliRouter`), sotto, richiudibili, le chiamate di prova
 * della Demo registrate in `ai_test_runs`. Le prove a pagamento e la base di conoscenza stanno in «Altre azioni».
 */
import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { escapeCsvCell } from "@/lib/csvExport";
import { Skeleton } from "@/components/ui/skeleton";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { ApriRiga, Avviso, Riquadro, Stato, Valori } from "@/components/admin/ai-shared/Pezzi";
import { Sparkline } from "@/components/admin/ai-shared/Sparkline";
import { ProveModelliRouter } from "@/components/admin/ai-monitor/ProveModelliRouter";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { toast } from "sonner";
import { Beaker, Database, Download } from "lucide-react";

type Period = "24h" | "7d" | "30d" | "90d";

interface DailyTrendPoint {
  date: string; // YYYY-MM-DD
  cost_usd: number;
  calls: number;
  avg_latency_ms: number;
}

interface RecentCall {
  id: string;
  created_at: string;
  cost_usd: number;
  latency_ms: number;
  user_rating: number | null;
  input_tokens: number;
  output_tokens: number;
  status: string | null;
  error: string | null;
}

interface ModelStat {
  model_id: string;
  provider: string;
  feature: string;
  n_calls: number;
  total_cost_usd: number;
  avg_cost_usd: number;
  avg_latency_ms: number;
  p50_latency_ms: number;
  p95_latency_ms: number;
  avg_rating: number | null;
  rated_count: number;
  avg_input_tokens: number;
  avg_output_tokens: number;
  last_call_at: string;
  daily_trend: DailyTrendPoint[];
  recent_calls: RecentCall[];
}

const FEATURE_LABELS: Record<string, string> = {
  silvio_admin_chat: "Silvio Superadmin",
  silvio_chat: "Silvio Cliente",
  ai_quote_from_capture: "Preventivo da foto",
  ai_orchestrator: "Consiglio di agenti",
  doc_router: "Smistamento documenti",
  computo_ai_extract: "Estrazione computo",
};

const PERIODI: Record<Period, string> = { "24h": "Ultime 24 ore", "7d": "7 giorni", "30d": "30 giorni", "90d": "90 giorni" };

const fmtUSD = (v: number, decimals = 4) =>
  `${Number(v).toFixed(decimals).replace(".", ",")} $`;

const fmtMs = (v: number) =>
  v >= 1000 ? `${(v / 1000).toFixed(1).replace(".", ",")} s` : `${Math.round(v)} ms`;

export default function AdminAITestLab() {
  const [period, setPeriod] = useState<Period>("7d");
  const [feature, setFeature] = useState<string>("all");
  const [aperta, setAperta] = useState(false);

  const { data: stats, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["admin-ai-test-lab-stats", period, feature],
    refetchInterval: 60_000,
    queryFn: async () => {
      // Aggregazione client-side: prendiamo righe grezze + group by model+feature
      // (per dataset piccoli funziona; se cresce molto, si può creare RPC dedicato)
      const since = new Date(Date.now() - parsePeriodMs(period)).toISOString();

      let q = supabase
        .from("ai_test_runs")
        .select("*")
        .gte("created_at", since)
        .order("created_at", { ascending: false })
        .limit(5000);

      if (feature !== "all") q = q.eq("feature", feature);

      const { data, error } = await q;
      if (error) throw error;

      // Group by (model_id, feature)
      const groups = new Map<string, ModelStat>();
      // Buffer per drill-down: ultime calls + daily trend per ogni gruppo
      const dailyByKey = new Map<string, Map<string, { cost: number; calls: number; latency_sum: number }>>();
      const recentByKey = new Map<string, RecentCall[]>();

      const dayKey = (d: Date) => {
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, "0");
        const dd = String(d.getDate()).padStart(2, "0");
        return `${y}-${m}-${dd}`;
      };

      for (const row of data ?? []) {
        const r = row as Record<string, unknown>;
        const key = `${r.model_id}__${r.feature}`;
        const existing = groups.get(key);
        const latency = Number(r.latency_ms ?? 0);
        const cost = Number(r.cost_usd ?? 0);
        const rating = r.user_rating != null ? Number(r.user_rating) : null;
        const createdAt = String(r.created_at);

        // daily trend
        const dailyMap = dailyByKey.get(key) ?? new Map();
        const dk = dayKey(new Date(createdAt));
        const dEntry = dailyMap.get(dk) ?? { cost: 0, calls: 0, latency_sum: 0 };
        dEntry.cost += cost;
        dEntry.calls += 1;
        dEntry.latency_sum += latency;
        dailyMap.set(dk, dEntry);
        dailyByKey.set(key, dailyMap);

        // recent calls (max 10 per gruppo, già ordinato desc dalla query)
        const recents = recentByKey.get(key) ?? [];
        if (recents.length < 10) {
          recents.push({
            id: String(r.id ?? `${key}-${recents.length}`),
            created_at: createdAt,
            cost_usd: cost,
            latency_ms: latency,
            user_rating: rating,
            input_tokens: Number(r.input_tokens ?? 0),
            output_tokens: Number(r.output_tokens ?? 0),
            status: r.status != null ? String(r.status) : null,
            error: r.error != null ? String(r.error) : null,
          });
          recentByKey.set(key, recents);
        }

        if (!existing) {
          groups.set(key, {
            model_id: String(r.model_id),
            provider: String(r.provider ?? "unknown"),
            feature: String(r.feature),
            n_calls: 1,
            total_cost_usd: cost,
            avg_cost_usd: cost,
            avg_latency_ms: latency,
            p50_latency_ms: latency,
            p95_latency_ms: latency,
            avg_rating: rating,
            rated_count: rating !== null ? 1 : 0,
            avg_input_tokens: Number(r.input_tokens ?? 0),
            avg_output_tokens: Number(r.output_tokens ?? 0),
            last_call_at: createdAt,
            daily_trend: [],
            recent_calls: [],
          });
        } else {
          existing.n_calls += 1;
          existing.total_cost_usd += cost;
          existing.avg_cost_usd = existing.total_cost_usd / existing.n_calls;
          existing.avg_latency_ms = (existing.avg_latency_ms * (existing.n_calls - 1) + latency) / existing.n_calls;
          existing.avg_input_tokens = (existing.avg_input_tokens * (existing.n_calls - 1) + Number(r.input_tokens ?? 0)) / existing.n_calls;
          existing.avg_output_tokens = (existing.avg_output_tokens * (existing.n_calls - 1) + Number(r.output_tokens ?? 0)) / existing.n_calls;
          if (rating !== null) {
            const prev = existing.avg_rating ?? 0;
            const prevCount = existing.rated_count;
            existing.avg_rating = (prev * prevCount + rating) / (prevCount + 1);
            existing.rated_count = prevCount + 1;
          }
        }
      }

      // Calcola p50/p95 per group
      const latencyByKey = new Map<string, number[]>();
      for (const row of data ?? []) {
        const r = row as Record<string, unknown>;
        const key = `${r.model_id}__${r.feature}`;
        if (!latencyByKey.has(key)) latencyByKey.set(key, []);
        latencyByKey.get(key)!.push(Number(r.latency_ms ?? 0));
      }
      for (const [key, arr] of latencyByKey) {
        arr.sort((a, b) => a - b);
        const stat = groups.get(key);
        if (stat) {
          stat.p50_latency_ms = arr[Math.floor(arr.length * 0.5)] ?? 0;
          stat.p95_latency_ms = arr[Math.floor(arr.length * 0.95)] ?? arr[arr.length - 1] ?? 0;
        }
      }

      // Riempie daily_trend (incluso giorni a 0 nel range richiesto) e recent_calls
      const periodStart = new Date(Date.now() - parsePeriodMs(period));
      periodStart.setHours(0, 0, 0, 0);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      for (const [key, stat] of groups) {
        const dailyMap = dailyByKey.get(key) ?? new Map();
        const trend: DailyTrendPoint[] = [];
        const cursor = new Date(periodStart);
        while (cursor <= today) {
          const k = dayKey(cursor);
          const v = dailyMap.get(k);
          trend.push({
            date: k,
            cost_usd: v?.cost ?? 0,
            calls: v?.calls ?? 0,
            avg_latency_ms: v && v.calls > 0 ? v.latency_sum / v.calls : 0,
          });
          cursor.setDate(cursor.getDate() + 1);
          if (trend.length > 95) break; // safety
        }
        stat.daily_trend = trend;
        stat.recent_calls = recentByKey.get(key) ?? [];
      }

      return Array.from(groups.values()).sort((a, b) => b.total_cost_usd - a.total_cost_usd);
    },
  });

  // Totali aggregati
  const totals = (stats ?? []).reduce(
    (acc, s) => ({
      n_calls: acc.n_calls + s.n_calls,
      total_cost: acc.total_cost + s.total_cost_usd,
      models: acc.models.add(s.model_id),
    }),
    { n_calls: 0, total_cost: 0, models: new Set<string>() }
  );

  // Export CSV: 1 riga per (modello × feature)
  const handleExportCSV = () => {
    if (!stats || stats.length === 0) return;
    const header = [
      "Modello",
      "Provider",
      "Feature",
      "N° calls",
      "Costo totale (USD)",
      "Costo medio (USD)",
      "P50 (ms)",
      "P95 (ms)",
      "Avg rating",
      "Rated count",
      "Avg input tokens",
      "Avg output tokens",
      "Last call",
    ].join(",");
    const escape = (v: string | number | null | undefined) => escapeCsvCell(v, ",");
    const rows = stats.map((s) =>
      [
        escape(s.model_id),
        escape(s.provider),
        escape(s.feature),
        escape(s.n_calls),
        escape(s.total_cost_usd.toFixed(6)),
        escape(s.avg_cost_usd.toFixed(6)),
        escape(Math.round(s.p50_latency_ms)),
        escape(Math.round(s.p95_latency_ms)),
        escape(s.avg_rating?.toFixed(2) ?? ""),
        escape(s.rated_count),
        escape(Math.round(s.avg_input_tokens)),
        escape(Math.round(s.avg_output_tokens)),
        escape(s.last_call_at),
      ].join(","),
    );
    const csv = [header, ...rows].join("\r\n");
    const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-test-lab-${period}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const prova = useProvaVeloce(() => void refetch());
  const conoscenza = useRicaricaConoscenza();

  return (
    <>
      <ProveModelliRouter />
      <ComandiPagina altre={[
        { etichetta: prova.inCorso === "recommended" ? "Prova in corso…" : "Prova un modello per fornitore (20)", icona: Beaker, gruppo: "Prove a pagamento", disabled: !!prova.inCorso, onSelect: () => prova.avvia("recommended") },
        { etichetta: prova.inCorso === "all" ? "Prova in corso…" : "Prova tutti (5 minuti, circa 0,20 $)", icona: Beaker, gruppo: "Prove a pagamento", disabled: !!prova.inCorso, onSelect: () => prova.avvia("all") },
        { etichetta: conoscenza.inCorso ? "Importazione in corso…" : "Importa MEGA_CERVELLO", icona: Database, gruppo: "Base di conoscenza", disabled: conoscenza.inCorso, onSelect: () => void conoscenza.avvia() },
        ...(stats?.length ? [{ etichetta: "Esporta il confronto in CSV", icona: Download, gruppo: "Esporta", onSelect: handleExportCSV }] : []),
      ]} />
      {prova.inCorso && <Avviso>Prova dei modelli in corso: può durare qualche minuto.</Avviso>}
      {conoscenza.inCorso && <Avviso>Importazione della base di conoscenza in corso: può durare diversi minuti.</Avviso>}
      {conoscenza.esito && <p className="px-1 text-xs text-muted-foreground">Base di conoscenza: {conoscenza.esito.inserted} parti su {conoscenza.esito.total_chunks}, {conoscenza.esito.sections_covered?.length ?? 0} sezioni.</p>}

      <Riquadro titolo="Prove della demo" nota="Le chiamate registrate per Demo Azienda con il modello scelto a mano." pieno
        azioni={<ApriRiga aperta={aperta} nome="prove della demo" onClick={() => setAperta(!aperta)} />}>
        {aperta && <>
          <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4">
            <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
              <SelectTrigger aria-label="Periodo" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(PERIODI).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={feature} onValueChange={setFeature}>
              <SelectTrigger aria-label="Funzione" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutte le funzioni</SelectItem>
                {Object.entries(FEATURE_LABELS).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}
              </SelectContent>
            </Select>
            <BottoneAggiorna inCorso={isFetching} onClick={() => void refetch()} />
            <Valori className="sm:ml-auto" voci={[
              { nome: "Chiamate", valore: totals.n_calls.toLocaleString("it-IT") },
              { nome: "Costo", valore: fmtUSD(totals.total_cost, 4) },
              { nome: "Per chiamata", valore: totals.n_calls > 0 ? fmtUSD(totals.total_cost / totals.n_calls, 4) : "—" },
              { nome: "Modelli", valore: totals.models.size },
            ]} />
          </div>
          {isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
          ) : error ? (
            <Avviso critico className="m-3">Non riesco a leggere le prove della demo: {(error as Error).message}</Avviso>
          ) : !stats?.length ? (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nessuna chiamata AI nel periodo selezionato.</p>
          ) : (
            <ElencoTabella
              nome="Confronto modelli"
              righe={stats}
              chiave={(s) => `${s.model_id}__${s.feature}`}
              colonne={[
                { titolo: "Modello", cella: (s) => <span title={s.model_id}>{s.model_id.split("/").slice(1).join("/") || s.model_id}</span> },
                { titolo: "Fornitore", cella: (s) => s.provider },
                { titolo: "Funzione", cella: (s) => FEATURE_LABELS[s.feature] ?? s.feature },
                { titolo: "Chiamate", numero: true, cella: (s) => s.n_calls },
                { titolo: "Costo medio", numero: true, cella: (s) => fmtUSD(s.avg_cost_usd, 6) },
                { titolo: "Costo totale", numero: true, cella: (s) => fmtUSD(s.total_cost_usd, 4) },
                { titolo: "Tempo tipico", numero: true, cella: (s) => fmtMs(s.p50_latency_ms) },
                { titolo: "Tempo lento", numero: true, cella: (s) => fmtMs(s.p95_latency_ms) },
                { titolo: "Voto", numero: true, cella: (s) => s.avg_rating != null ? `${s.avg_rating.toFixed(1).replace(".", ",")} (${s.rated_count})` : "—" },
                { titolo: "Andamento", telefono: "destra", cella: (s) => s.daily_trend.length >= 2 ? (
                  <Sparkline data={s.daily_trend.map((d) => ({ date: d.date, value: d.cost_usd }))} tooltipPrefix="Costo giornaliero" formatValue={(v) => fmtUSD(v, 4)} trendDirection="lower-is-better" width={70} height={20} />
                ) : "—" },
              ]}
              dettaglio={(s) => (s.daily_trend.length >= 2 || s.recent_calls.length > 0) && <DettaglioModello stat={s} />}
            />
          )}
        </>}
      </Riquadro>
      {prova.finestra}
    </>
  );
}

/** Costo e velocità giorno per giorno, e le ultime 10 chiamate. */
function DettaglioModello({ stat }: { stat: ModelStat }) {
  const costi = stat.daily_trend.map((d) => d.cost_usd);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">Costo giornaliero
          <Sparkline data={stat.daily_trend.map((d) => ({ date: d.date, value: d.cost_usd }))} width={180} height={32} trendDirection="lower-is-better" showLastValue formatValue={(v) => fmtUSD(v, 4)} />
        </span>
        <span>Media <span className="tabular-nums text-foreground">{fmtUSD(costi.reduce((s, c) => s + c, 0) / Math.max(costi.length, 1), 4)}</span></span>
        <span>Picco <span className="tabular-nums text-foreground">{fmtUSD(Math.max(...costi, 0), 4)}</span></span>
        <span className="flex items-center gap-2">Tempo medio
          <Sparkline data={stat.daily_trend.map((d) => ({ date: d.date, value: d.avg_latency_ms }))} width={180} height={32} trendDirection="lower-is-better" showLastValue formatValue={fmtMs} />
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border bg-background">
        <ElencoTabella
          nome={`Ultime chiamate a ${stat.model_id}`}
          righe={stat.recent_calls}
          chiave={(c) => c.id}
          colonne={[
            { titolo: `Ultime ${stat.recent_calls.length} chiamate`, cella: (c) => new Date(c.created_at).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) },
            { titolo: "Costo", numero: true, cella: (c) => fmtUSD(c.cost_usd, 6) },
            { titolo: "Tempo", numero: true, cella: (c) => fmtMs(c.latency_ms) },
            { titolo: "Token in", numero: true, cella: (c) => c.input_tokens.toLocaleString("it-IT") },
            { titolo: "Token out", numero: true, cella: (c) => c.output_tokens.toLocaleString("it-IT") },
            { titolo: "Voto", numero: true, cella: (c) => c.user_rating ?? "—" },
          ]}
        />
      </div>
    </div>
  );
}

/** Una domanda a ogni modello ammesso (`test-ai-models-suite`): il risultato resta anche in `ai_test_runs`. */
interface SmokeTestResult {
  model_id: string;
  provider: string;
  ok: boolean;
  latency_ms?: number;
  cost_usd?: number;
  tokens?: { in: number; out: number };
  answer_preview?: string;
  error?: string;
}
interface SmokeTestResponse {
  tested: number;
  success: number;
  failed: number;
  duration_ms: number;
  mode: string;
  total_allowed_models: number;
  results: SmokeTestResult[];
  summary_by_provider: Record<string, { ok: number; failed: number }>;
}

function useProvaVeloce(onComplete: () => void) {
  const [open, setOpen] = useState(false);
  const [response, setResponse] = useState<SmokeTestResponse | null>(null);
  const [mode, setMode] = useState<"recommended" | "all">("recommended");

  const mutation = useMutation({
    mutationFn: async (m: typeof mode) => {
      const { data, error } = await supabase.functions.invoke<SmokeTestResponse>(
        "test-ai-models-suite",
        { body: { mode: m, concurrency: 5 } },
      );
      if (error) throw error;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const errMaybe = (data as any)?.error;
      if (errMaybe) throw new Error(String(errMaybe));
      return data!;
    },
    onSuccess: (data) => {
      setResponse(data);
      setOpen(true);
      toast.success(
        `Prova finita: ${data.success} modelli su ${data.tested} rispondono`,
        { description: `Durata ${fmtMs(data.duration_ms)}, costo circa ${fmtUSD(costoProva(data))}` },
      );
      onComplete();
    },
    onError: (e) => toast.error("Prova dei modelli fallita", { description: String(e) }),
  });

  const start = (m: typeof mode) => {
    setMode(m);
    setResponse(null);
    mutation.mutate(m);
  };

  const finestra = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[80vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Prova dei modelli{response?.mode === "all" ? ": tutti" : ""}</DialogTitle>
          <DialogDescription>
            {response && `Rispondono ${response.success} su ${response.tested}, in ${fmtMs(response.duration_ms)}, per circa ${fmtUSD(costoProva(response))}. Modelli ammessi in tutto: ${response.total_allowed_models}.`}
          </DialogDescription>
        </DialogHeader>
        {response && (
          <div className="space-y-3">
            <Valori voci={Object.entries(response.summary_by_provider)
              .sort(([, a], [, b]) => b.ok + b.failed - (a.ok + a.failed))
              .map(([p, s]) => ({ nome: p, valore: `${s.ok}/${s.ok + s.failed}`, tono: s.failed === 0 ? "neutro" as const : "critico" as const }))} />
            <div className="overflow-hidden rounded-lg border">
              <ElencoTabella
                nome="Risultati della prova"
                righe={response.results}
                chiave={(r) => r.model_id}
                colonne={[
                  { titolo: "Modello", cella: (r) => r.model_id },
                  { titolo: "Esito", cella: (r) => <Stato tono={r.ok ? "buono" : "critico"}>{r.ok ? "Risponde" : "Errore"}</Stato>, telefono: "destra" },
                  { titolo: "Tempo", numero: true, cella: (r) => r.latency_ms ? fmtMs(r.latency_ms) : "—" },
                  { titolo: "Costo", numero: true, cella: (r) => r.cost_usd ? fmtUSD(r.cost_usd, 6) : "—" },
                  { titolo: "Risposta o errore", telefono: "intera", cella: (r) => <span className={r.ok ? undefined : "text-red-700"}><TestoLungo testo={r.ok ? r.answer_preview : r.error} className="md:max-w-56 xl:max-w-64" /></span> },
                ]}
              />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
  return { avvia: start, inCorso: mutation.isPending ? mode : null, finestra };
}

const costoProva = (r: SmokeTestResponse) => r.results.reduce((s, x) => s + (x.cost_usd ?? 0), 0);

/** Rilegge `admin/mega-cervello.md` dal bucket e sostituisce la base di conoscenza di Silvio (`silvio-kb-ingest-mega`). */
function useRicaricaConoscenza() {
  const confirm = useConfirm();
  const [stats, setStats] = useState<{
    total_chunks?: number;
    inserted?: number;
    skipped_dedup?: number;
    errors?: number;
    sections_covered?: string[];
  } | null>(null);

  const ingestMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke("silvio-kb-ingest-mega", {
        body: { replace_existing: true, storage_path: "admin/mega-cervello.md" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: (data) => {
      setStats(data?.summary ?? null);
      toast.success(
        `Base di conoscenza aggiornata: ${data?.summary?.inserted ?? 0} parti aggiunte`,
        { description: `Sezioni: ${(data?.summary?.sections_covered ?? []).length}` },
      );
    },
    onError: (e) => {
      toast.error("Importazione non riuscita", { description: String(e) });
    },
  });

  const handleIngest = async () => {
    const confirmed = await confirm({
      title: "Reimportare MEGA_CERVELLO?",
      description: "L'operazione sostituisce i chunk esistenti, puo durare diversi minuti e va lanciata solo dopo aver aggiornato il file sorgente.",
      confirmLabel: "Reimporta",
    });
    if (!confirmed) return;
    ingestMutation.mutate();
  };

  return { avvia: handleIngest, inCorso: ingestMutation.isPending, esito: stats };
}

function parsePeriodMs(p: Period): number {
  const map: Record<Period, number> = {
    "24h": 24 * 60 * 60 * 1000,
    "7d": 7 * 24 * 60 * 60 * 1000,
    "30d": 30 * 24 * 60 * 60 * 1000,
    "90d": 90 * 24 * 60 * 60 * 1000,
  };
  return map[p];
}
