/**
 * Quanto costa e quanto rende l'AI: numeri del periodo, aziende con i modelli usati, funzioni, modelli più costosi,
 * listini e soglie di avviso.
 */
import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { escapeCsvCell } from "@/lib/csvExport";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Link } from "react-router-dom";
import { Bot, Download } from "lucide-react";
import { toast } from "sonner";
import {
  useAIUsageMonitor, type AIUsageSummary, type AIUsageTopModel,
} from "@/hooks/useAIUsageMonitor";
import { AICostHealthPanel, AvvisoPiccoSpesa } from "@/components/admin/ai-monitor/AICostHealthPanel";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { Sparkline } from "@/components/admin/ai-shared/Sparkline";
import { CampoRicerca, FILTRI_A_CAPO } from "@/components/admin/CampoRicerca";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { AIPricingValidator } from "@/components/admin/settings/AIPricingValidator";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";

// ─── Thresholds ──────────────────────────────────────────

interface AIUsageThreshold {
  id: string;
  plan_id: string;
  daily_limit_eur: number;
  monthly_limit_eur: number;
}

const PLAN_LABELS: Record<string, string> = {
  "__default__": "Tutti gli altri",
  "basic": "Basic",
  "pro": "Pro",
  "enterprise": "Enterprise",
};

const THRESHOLDS_KEY = ["admin", "ai-usage-thresholds"] as const;

function useThresholdsList() {
  return useQuery({
    queryKey: THRESHOLDS_KEY,
    queryFn: async (): Promise<AIUsageThreshold[]> => {
      const { data, error } = await (supabase
        .from("ai_usage_thresholds" as never)
        .select("id, plan_id, daily_limit_eur, monthly_limit_eur")
        .order("plan_id" as never) as unknown as Promise<{
        data: AIUsageThreshold[] | null;
        error: { message: string } | null;
      }>);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    staleTime: 60_000,
  });
}

function useUpdateThreshold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id, daily_limit_eur, monthly_limit_eur,
    }: {
      id: string;
      daily_limit_eur: number;
      monthly_limit_eur: number;
    }) => {
      const { error } = await (supabase
        .from("ai_usage_thresholds" as never)
        .update({
          daily_limit_eur,
          monthly_limit_eur,
          updated_at: new Date().toISOString(),
        } as never)
        .eq("id" as never, id) as unknown as Promise<{
        error: { message: string } | null;
      }>);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Soglia aggiornata");
      void qc.invalidateQueries({ queryKey: THRESHOLDS_KEY });
    },
    onError: (err: Error) => toast.error(err.message),
  });
}

function AIUsageThresholdsPanel() {
  const { data: thresholds = [], isLoading } = useThresholdsList();
  const updateThreshold = useUpdateThreshold();
  const [bozza, setBozza] = useState<{ id: string; giorno: string; mese: string } | null>(null);

  const salva = () => {
    if (!bozza) return;
    const d = parseFloat(bozza.giorno);
    const m = parseFloat(bozza.mese);
    if (isNaN(d) || isNaN(m)) {
      toast.error("Valori non validi");
      return;
    }
    if (d < 0 || m < 0) {
      toast.error("I valori non possono essere negativi");
      return;
    }
    if (d > m) {
      toast.error("La soglia giornaliera non può superare quella mensile");
      return;
    }
    updateThreshold.mutate({ id: bozza.id, daily_limit_eur: d, monthly_limit_eur: m });
    setBozza(null);
  };
  const cifra = (riga: AIUsageThreshold, campo: "giorno" | "mese", passo: number) => bozza?.id === riga.id
    ? <Input type="number" aria-label={campo === "giorno" ? "Soglia del giorno" : "Soglia del mese"} value={bozza[campo]} min={0} step={passo} className="ml-auto h-7 w-28 text-right text-xs" onChange={(e) => setBozza({ ...bozza, [campo]: e.target.value })} />
    : EUR.format(Number(campo === "giorno" ? riga.daily_limit_eur : riga.monthly_limit_eur));

  return (
    <Riquadro titolo="Soglie di avviso per piano" nota="Se un'azienda le supera, parte un'email al super admin." pieno>
      {isLoading ? (
        <div className="space-y-2 p-4"><Skeleton className="h-8" /><Skeleton className="h-8" /></div>
      ) : thresholds.length === 0 ? (
        <p className="px-4 py-4 text-sm text-muted-foreground">Nessuna soglia configurata.</p>
      ) : (
        <ElencoTabella
          nome="Soglie di avviso per piano"
          righe={thresholds}
          chiave={(r) => r.id}
          colonne={[
            { titolo: "Piano", cella: (r) => PLAN_LABELS[r.plan_id] ?? r.plan_id },
            { titolo: "Al giorno", numero: true, cella: (r) => cifra(r, "giorno", 0.5) },
            { titolo: "Al mese", numero: true, cella: (r) => cifra(r, "mese", 5) },
          ]}
          comandi={(r) => bozza?.id === r.id ? (
            <>
              <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setBozza(null)} disabled={updateThreshold.isPending}>Annulla</Button>
              <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={salva} disabled={updateThreshold.isPending}>Salva</Button>
            </>
          ) : (
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setBozza({ id: r.id, giorno: String(r.daily_limit_eur), mese: String(r.monthly_limit_eur) })}>Modifica</Button>
          )}
        />
      )}
    </Riquadro>
  );
}

// Quattro decimali fissi: i costi sono centesimi, e in colonna le cifre restano allineate.
const EUR = new Intl.NumberFormat("it-IT", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 4, maximumFractionDigits: 4, useGrouping: "always" });
const EUR_TOTALE = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" });
const NUM = new Intl.NumberFormat("it-IT");

const PCT = (v: number) => `${v.toFixed(1).replace(".", ",")}%`;

const FUNZIONI: Record<string, string> = {
  render: "Render",
  chat: "Chat",
  voice: "Voce",
  doc_analysis: "Lettura documenti",
  automation: "Automazioni",
  other: "Altro",
};

function ModelliDellAzienda({ row }: { row: AIUsageSummary }) {
  return (
    <div className="overflow-hidden rounded-lg border bg-background">
      <ElencoTabella
        nome={`Modelli usati da ${row.company_name}`}
        righe={row.models_breakdown}
        chiave={(m) => `${m.provider}|${m.model}`}
        colonne={[
          { titolo: `Modelli usati (${row.models_breakdown.length})`, cella: (m) => m.model },
          { titolo: "Fornitore", cella: (m) => m.provider },
          { titolo: "Richieste", numero: true, cella: (m) => NUM.format(m.requests) },
          { titolo: "Costo", numero: true, cella: (m) => EUR.format(m.cost_eur) },
          { titolo: "Ricavi", numero: true, cella: (m) => EUR.format(m.revenue_eur) },
          { titolo: "Quota", numero: true, cella: (m) => PCT(m.share_pct) },
        ]}
      />
    </div>
  );
}

function TopModels({ topModels }: { topModels: AIUsageTopModel[] }) {
  if (topModels.length === 0) return null;
  return (
    <Riquadro titolo="I 5 modelli che costano di più" nota="Su tutte le aziende: serve a decidere se cambiare modello a un compito." pieno>
      <ElencoTabella
        nome="Modelli più costosi"
        righe={topModels.slice(0, 5)}
        chiave={(m) => `${m.provider}|${m.model}`}
        colonne={[
          { titolo: "Modello", cella: (m) => m.model },
          { titolo: "Fornitore", cella: (m) => m.provider },
          { titolo: "Richieste", numero: true, cella: (m) => NUM.format(m.requests) },
          { titolo: "Costo", numero: true, cella: (m) => EUR.format(m.cost_eur) },
          { titolo: "Aziende", numero: true, cella: (m) => m.companies_using },
          { titolo: "Quota", numero: true, cella: (m) => PCT(m.share_pct) },
        ]}
      />
    </Riquadro>
  );
}

// ─── Period presets ──────────────────────────────────────

type PeriodPreset = "today" | "7d" | "30d" | "month" | "custom";

function presetToRange(p: PeriodPreset): { dateFrom: string; dateTo: string } {
  const today = new Date();
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  switch (p) {
    case "today":
      return { dateFrom: fmt(today), dateTo: fmt(today) };
    case "7d": {
      const from = new Date(today);
      from.setDate(from.getDate() - 6);
      return { dateFrom: fmt(from), dateTo: fmt(today) };
    }
    case "30d": {
      const from = new Date(today);
      from.setDate(from.getDate() - 29);
      return { dateFrom: fmt(from), dateTo: fmt(today) };
    }
    case "month": {
      const from = new Date(today.getFullYear(), today.getMonth(), 1);
      return { dateFrom: fmt(from), dateTo: fmt(today) };
    }
    case "custom":
      return { dateFrom: "", dateTo: "" };
  }
}

function csvEscape(v: string | number | null | undefined): string {
  return escapeCsvCell(v, ",");
}

export function AIUsageMonitor() {
  const [provider, setProvider] = useState("all");
  const [period, setPeriod] = useState<PeriodPreset>("30d");
  const [dateFrom, setDateFrom] = useState(() => presetToRange("30d").dateFrom);
  const [dateTo, setDateTo] = useState(() => presetToRange("30d").dateTo);
  const [search, setSearch] = useState("");

  const invalidRange =
    dateFrom && dateTo && new Date(dateFrom) > new Date(dateTo);

  useEffect(() => {
    if (invalidRange) {
      toast.error("Intervallo date non valido: data iniziale > data finale");
    }
  }, [invalidRange]);

  const handlePresetChange = (p: PeriodPreset) => {
    setPeriod(p);
    if (p !== "custom") {
      const r = presetToRange(p);
      setDateFrom(r.dateFrom);
      setDateTo(r.dateTo);
    }
  };

  const { data, isLoading, isRefetching, refetch, error: usageError } = useAIUsageMonitor({
    provider,
    dateFrom: !invalidRange && dateFrom ? dateFrom : undefined,
    dateTo: !invalidRange && dateTo ? dateTo : undefined,
  });

  const summaries = useMemo(() => data?.summaries ?? [], [data?.summaries]);
  const kpis = data?.kpis;

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return summaries;
    return summaries.filter(
      (s) =>
        s.company_name.toLowerCase().includes(q) ||
        s.top_provider.toLowerCase().includes(q) ||
        s.top_model.toLowerCase().includes(q),
    );
  }, [summaries, search]);

  const topSpender = useMemo(() => {
    if (summaries.length === 0) return null;
    return summaries.reduce((prev, cur) =>
      cur.month_cost_eur > prev.month_cost_eur ? cur : prev,
    );
  }, [summaries]);

  const avgPerCompany = useMemo(() => {
    if (summaries.length === 0) return 0;
    const total = summaries.reduce((acc, s) => acc + s.month_cost_eur, 0);
    return total / summaries.length;
  }, [summaries]);

  const downloadCSV = (csvContent: string, filenameSuffix: string) => {
    const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-usage-${filenameSuffix}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCSV = () => {
    if (filteredSummaries.length === 0) return;
    const header = [
      "Azienda",
      "Costo Oggi (EUR)",
      "Costo Mese (EUR)",
      "Ricavi Mese (EUR)",
      "Margine Mese (EUR)",
      "Richieste Mese",
      "Top Provider",
      "Top Modello",
    ].join(",");
    const rows = filteredSummaries.map((r) =>
      [
        csvEscape(r.company_name),
        csvEscape(r.today_cost_eur.toFixed(4)),
        csvEscape(r.month_cost_eur.toFixed(4)),
        csvEscape(r.month_revenue_eur.toFixed(4)),
        csvEscape(r.month_margin_eur.toFixed(4)),
        csvEscape(r.month_requests),
        csvEscape(r.top_provider),
        csvEscape(r.top_model),
      ].join(","),
    );
    downloadCSV([header, ...rows].join("\r\n"), "summary");
  };

  /** Export drill-down completo: una riga per (azienda \u00D7 modello). Pesante ma utile per pivot. */
  const handleExportDrilldownCSV = () => {
    if (filteredSummaries.length === 0) return;
    const header = [
      "Azienda",
      "Provider",
      "Modello",
      "Richieste",
      "Costo (EUR)",
      "Ricavi (EUR)",
      "Margine (EUR)",
      "Share %",
    ].join(",");
    const rows: string[] = [];
    for (const company of filteredSummaries) {
      if (company.models_breakdown.length === 0) {
        // Fallback: include la company anche se non ha breakdown (es. solo render)
        rows.push([
          csvEscape(company.company_name),
          csvEscape(company.top_provider),
          csvEscape(company.top_model),
          csvEscape(company.month_requests),
          csvEscape(company.month_cost_eur.toFixed(4)),
          csvEscape(company.month_revenue_eur.toFixed(4)),
          csvEscape(company.month_margin_eur.toFixed(4)),
          "100.0",
        ].join(","));
        continue;
      }
      for (const m of company.models_breakdown) {
        rows.push([
          csvEscape(company.company_name),
          csvEscape(m.provider),
          csvEscape(m.model),
          csvEscape(m.requests),
          csvEscape(m.cost_eur.toFixed(4)),
          csvEscape(m.revenue_eur.toFixed(4)),
          csvEscape(m.margin_eur.toFixed(4)),
          csvEscape(m.share_pct.toFixed(1)),
        ].join(","));
      }
    }
    downloadCSV([header, ...rows].join("\r\n"), "drilldown");
  };

  const d = data?.diagnostic;
  const righeLette = d ? d.ai_usage_log_rows + d.render_sessions_rows : 0;
  const erroreFonti = !!(d?.ai_usage_log_error || d?.render_sessions_error);
  const renderSenzaCosto = !!d && d.render_sessions_completed > 0 && d.render_sessions_with_cost === 0;
  const marginePct = kpis?.margin_pct_month ?? 0;

  return (
    <>
      <ComandiPagina
        azioni={<BottoneAggiorna inCorso={isLoading || isRefetching} onClick={() => void refetch()} />}
        altre={filteredSummaries.length > 0 ? [
          { etichetta: "Esporta una riga per azienda", icona: Download, onSelect: handleExportCSV },
          { etichetta: "Esporta azienda per modello", icona: Download, onSelect: handleExportDrilldownCSV },
        ] : undefined}
      />
      <AvvisoPiccoSpesa />
      {invalidRange && <Avviso critico>Intervallo date non valido. I dati mostrati potrebbero non essere filtrati.</Avviso>}
      {/* Senza questo, una lettura fallita si vedrebbe come «costi a zero». */}
      {usageError && (
        <Avviso critico azioni={<Button variant="outline" size="sm" className="h-8" onClick={() => void refetch()}>Riprova</Button>}>
          I consumi AI non sono stati letti: i numeri mancanti sono segnati con «—».
        </Avviso>
      )}
      {d?.truncated && <Avviso critico>Troppe righe nel periodo scelto: i totali sono parziali. Restringi l'intervallo di date.</Avviso>}
      {d && (erroreFonti || righeLette === 0 || renderSenzaCosto) && (
        <Avviso critico={erroreFonti}>
          <p className="font-medium">Da dove vengono i dati</p>
          <ul className="list-disc pl-4">
            <li>Registro dei consumi: {d.ai_usage_log_rows} righe{d.ai_usage_log_error && ` · errore: ${d.ai_usage_log_error}`}</li>
            <li>
              Render: {d.render_sessions_rows} righe
              {d.render_sessions_rows > 0 && ` (${d.render_sessions_completed} completati, ${d.render_sessions_with_cost} con un costo${d.render_sessions_zero_cost > 0 ? `, ${d.render_sessions_zero_cost} a costo 0` : ""}${d.render_sessions_used_legacy_cost > 0 ? `, ${d.render_sessions_used_legacy_cost} col costo di una volta` : ""})`}
              {d.render_sessions_error && ` · errore: ${d.render_sessions_error}`}
            </li>
          </ul>
          {d.ai_usage_log_error?.includes("not find the table") && <p>Manca la tabella dei consumi (ai_usage_log): chat, voce e lettura dei documenti non vengono contate.</p>}
          {renderSenzaCosto && <p>{d.render_sessions_completed} render completati ma nessuno ha il costo registrato: la funzione che li genera non salva il costo (cost_real_api), oppure il fornitore non lo comunica.</p>}
          {d.render_sessions_rows === 0 && !d.render_sessions_error && righeLette === 0 && <p>Nessun dato nel periodo scelto. Prova ad allargare le date; se resta vuoto, controlla i permessi di lettura sui render.</p>}
        </Avviso>
      )}

      <NumeriPagina inAttesa={isLoading} errore={!!usageError} numeri={[
        { nome: "Costo oggi", valore: kpis ? EUR_TOTALE.format(kpis.total_cost_today ?? 0) : "—" },
        { nome: "Costo mese", valore: kpis ? EUR_TOTALE.format(kpis.total_cost_month ?? 0) : "—", spiega: summaries.length > 0 ? `Media per azienda: ${EUR_TOTALE.format(avgPerCompany)}` : undefined },
        { nome: "Ricavi", valore: kpis ? EUR_TOTALE.format(kpis.total_revenue_month ?? 0) : "—", spiega: "Quanto le aziende hanno pagato per l'AI nel mese" },
        { nome: "Margine", valore: kpis ? EUR_TOTALE.format(kpis.total_margin_month ?? 0) : "—", spiega: "Ricavi meno costi dei fornitori" },
        { nome: "Margine %", valore: kpis ? PCT(marginePct) : "—", tono: marginePct > 0 && marginePct < 20 ? "critico" : marginePct >= 20 && marginePct < 50 ? "attenzione" : "neutro",
          spiega: marginePct >= 50 ? "Margine sano" : marginePct >= 20 ? "Margine basso" : marginePct > 0 ? "Margine critico" : "Nessun ricavo" },
        { nome: "Aziende oggi", valore: kpis ? NUM.format(kpis.active_companies_today ?? 0) : "—", spiega: summaries.length > 0 ? `${summaries.length} nel periodo` : undefined },
        { nome: "Spende di più", valore: topSpender?.company_name ?? "—", spiega: topSpender ? EUR_TOTALE.format(topSpender.month_cost_eur) : "Nessun dato" },
      ]} />

      <p className="text-xs text-muted-foreground">Qui si contano solo le chiamate AI. Quanto rende un'azienda, canone compreso, è in <Link className="underline underline-offset-2" to="/admin/consumi">Consumi per azienda</Link>.</p>

      <BarraElenco label="Filtra i consumi" classeFiltri={FILTRI_A_CAPO} destra={
        <p className="flex h-8 items-center text-xs text-muted-foreground">{filteredSummaries.length}{filteredSummaries.length !== summaries.length ? ` di ${summaries.length}` : ""} aziende</p>
      }>
        <CampoRicerca rigaIntera etichetta="Cerca un'azienda o un modello" placeholder="Azienda o modello…" valore={search} onCambia={setSearch} />
        <Select value={period} onValueChange={(v) => handlePresetChange(v as PeriodPreset)}>
          <SelectTrigger aria-label="Periodo" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="today">Oggi</SelectItem>
            <SelectItem value="7d">Ultimi 7 giorni</SelectItem>
            <SelectItem value="30d">Ultimi 30 giorni</SelectItem>
            <SelectItem value="month">Mese corrente</SelectItem>
            <SelectItem value="custom">Personalizzato</SelectItem>
          </SelectContent>
        </Select>
        {period === "custom" && (
          <div className="flex items-center gap-1">
            <Input type="date" aria-label="Dal" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="h-8 w-36 text-xs" max={dateTo || undefined} />
            <Input type="date" aria-label="Al" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="h-8 w-36 text-xs" min={dateFrom || undefined} />
          </div>
        )}
        <Select value={provider} onValueChange={setProvider}>
          <SelectTrigger aria-label="Fornitore" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti i fornitori</SelectItem>
            <SelectItem value="openai">OpenAI</SelectItem>
            <SelectItem value="anthropic">Anthropic</SelectItem>
            <SelectItem value="elevenlabs">ElevenLabs</SelectItem>
            <SelectItem value="other">Altro</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-4">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : usageError && !data ? (
            <p className="p-6 text-center text-sm text-muted-foreground">Elenco non disponibile.</p>
          ) : filteredSummaries.length === 0 ? (
            <StatoVuoto icona={Bot} titolo={search ? "Nessun risultato per la ricerca" : "Nessun utilizzo AI registrato nel periodo selezionato"} testo="I dati vengono registrati quando le aziende usano funzionalità AI" />
          ) : (
            <ElencoTabella
              nome="Consumi AI per azienda"
              righe={filteredSummaries}
              chiave={(r) => r.company_id}
              colonne={[
                { titolo: "Azienda", cella: (r) => r.company_name },
                { titolo: "Costo oggi", numero: true, cella: (r) => EUR.format(r.today_cost_eur) },
                { titolo: "Costo mese", numero: true, cella: (r) => EUR.format(r.month_cost_eur) },
                { titolo: "Ricavi mese", numero: true, cella: (r) => EUR.format(r.month_revenue_eur) },
                { titolo: "Richieste", numero: true, cella: (r) => NUM.format(r.month_requests) },
                { titolo: "Andamento", telefono: "destra", cella: (r) => r.daily_trend.length >= 2 ? (
                  <Sparkline data={r.daily_trend.map((g) => ({ date: g.date, value: g.cost_eur }))} tooltipPrefix="Costo giornaliero" formatValue={(v) => EUR.format(v)} trendDirection="lower-is-better" width={70} height={20} />
                ) : "—" },
                { titolo: "Fornitore", cella: (r) => r.top_provider },
                { titolo: "Modello più usato", cella: (r) => r.top_model, classe: "max-w-64 truncate", suggerimento: (r) => r.top_model },
              ]}
              dettaglio={(r) => r.models_breakdown.length > 0 && <ModelliDellAzienda row={r} />}
            />
          )}
        </CardContent>
      </Card>

      {!isLoading && !!data?.featureBreakdown?.length && (
        <Riquadro titolo="Per funzione" nota="Quale prodotto AI consuma di più." pieno>
          <ElencoTabella
            nome="Costi e ricavi per funzione"
            righe={data.featureBreakdown}
            chiave={(f) => f.feature}
            colonne={[
              { titolo: "Funzione", cella: (f) => FUNZIONI[f.feature] ?? f.feature },
              { titolo: "Richieste", numero: true, cella: (f) => NUM.format(f.requests) },
              { titolo: "Costo", numero: true, cella: (f) => EUR.format(f.cost_eur) },
              { titolo: "Ricavi", numero: true, cella: (f) => EUR.format(f.revenue_eur) },
              { titolo: "Margine", numero: true, cella: (f) => <Stato tono={f.margin_eur > 0 ? "neutro" : "critico"}>{f.revenue_eur > 0 ? Math.round((f.margin_eur / f.revenue_eur) * 100) : 0}%</Stato> },
            ]}
          />
        </Riquadro>
      )}
      {!isLoading && data?.topModels && <TopModels topModels={data.topModels} />}
      <AICostHealthPanel />
      <AIPricingValidator />
      <AIUsageThresholdsPanel />
    </>
  );
}
