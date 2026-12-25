/**
 * Operazioni → Sincronizzazioni: i registri dei lavori automatici. Il titolo e le schede li dà l'hub Operazioni; i quattro
 * registri stanno accanto al titolo e nell'indirizzo (?registro=stripe: ci arriva la scheda Stripe di Integrazioni).
 */
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { format, formatDistanceStrict } from "date-fns";
import { it } from "date-fns/locale";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { AITabsList } from "@/components/admin/ai-shared/AITabsList";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { MetricheFunzioni } from "@/components/admin/MetricheFunzioni";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { colonnaTesto } from "@/components/admin/settings/colonnaTesto";
import { LetturaFallita } from "@/components/admin/settings/LetturaFallita";
import { StatoTesto } from "@/components/admin/settings/StatoTesto";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";

type DateRange = "day" | "week" | "month";

const GIORNI: Record<DateRange, number> = { day: 1, week: 7, month: 30 };
const dal = (periodo: DateRange) => new Date(Date.now() - GIORNI[periodo] * 86_400_000).toISOString();

const REGISTRI = [
  { value: "sync", label: "Calendario Google" },
  { value: "stripe", label: "Stripe" },
  { value: "dunning", label: "Recupero pagamenti" },
  { value: "edge", label: "Funzioni server" },
];

export default function SyncLogs() {
  const [parametri, setParametri] = useSearchParams();
  return (
    <AITabsList tabs={REGISTRI} value={parametri.get("registro") ?? "sync"}
      onValueChange={(registro) => setParametri((prima) => {
        const dopo = new URLSearchParams(prima);
        if (registro === "sync") dopo.delete("registro");
        else dopo.set("registro", registro);
        return dopo;
      }, { replace: true })}
      contents={{ sync: <CalendarioGoogle />, stripe: <StripeEventsTab />, dunning: <DunningAttemptsTab />, edge: <MetricheFunzioni /> }} />
  );
}

// ─── Pezzi comuni ────────────────────────────────────

function Tendina<T extends string>({ etichetta, valore, onCambia, voci }: { etichetta: string; valore: T; onCambia: (v: NoInfer<T>) => void; voci: Record<NoInfer<T>, string> }) {
  return (
    <Select value={valore} onValueChange={(v) => onCambia(v as T)}>
      <SelectTrigger aria-label={etichetta} className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
      <SelectContent>
        {(Object.entries(voci) as [T, string][]).map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

const PERIODI: Record<DateRange, string> = { day: "Ultimo giorno", week: "Ultima settimana", month: "Ultimo mese" };

const Conteggio = ({ children }: { children: ReactNode }) => <span className="text-xs tabular-nums text-muted-foreground">{children}</span>;

/** La scheda dell'elenco: caricamento, errore e vuoto sono gli stessi nei tre registri. */
function Elenco({ lettura, errore, vuoto, children }: {
  lettura: { isLoading: boolean; isError: boolean; error: unknown; refetch: () => unknown };
  errore: string;
  /** Scritto quando non c'è nessuna riga. */
  vuoto: string | false;
  children: ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        {lettura.isLoading ? (
          <div className="space-y-2 p-3">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : lettura.isError ? (
          <LetturaFallita testo={errore} dettaglio={lettura.error instanceof Error ? lettura.error.message : "Riprova tra qualche secondo."} onRiprova={() => void lettura.refetch()} />
        ) : vuoto ? <StatoVuoto icona={RefreshCw} titolo={vuoto} /> : children}
      </CardContent>
    </Card>
  );
}

// ─── Calendario Google ───────────────────────────────

type StatusFilter = "all" | "running" | "completed" | "failed";

interface EsitoUtente {
  userId?: string;
  user_id?: string;
  error?: string;
  pull?: { pulled?: number };
  reconcile?: { created?: number; updated?: number; removed?: number };
}

function StatoSync({ stato }: { stato: string }) {
  if (stato === "running") return <StatoTesto tono="attenzione">In corso</StatoTesto>;
  if (stato === "failed" || stato === "error") return <StatoTesto tono="errore">Fallito</StatoTesto>;
  return <StatoTesto>{stato === "completed" ? "Completato" : stato}</StatoTesto>;
}

function CalendarioGoogle() {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [dateRange, setDateRange] = useState<DateRange>("week");

  const lettura = useQuery({
    queryKey: ["sync-logs", statusFilter, dateRange],
    queryFn: async () => {
      let query = supabase
        .from("google_calendar_sync_log")
        .select("*")
        .order("started_at", { ascending: false })
        .limit(50);

      if (statusFilter !== "all") {
        query = query.eq("status", statusFilter);
      }

      const { data, error } = await query.gte("started_at", dal(dateRange));
      if (error) throw error;
      return data;
    },
    refetchInterval: 30000,
    staleTime: 30_000,
  });
  const { data: logs = [], isLoading, isError, isFetching, refetch } = lettura;

  const totale = logs.length;
  const fallite = logs.filter((l) => l.status === "failed" || l.status === "error").length;
  const riuscite = totale > 0 ? Math.round(((totale - fallite) / totale) * 100) : 100;

  return (
    <>
      <ComandiPagina azioni={<BottoneAggiorna onClick={() => void refetch()} inCorso={isFetching} />} />

      <NumeriPagina titolo="Calendario Google" icona={RefreshCw} inAttesa={isLoading}
        destra={<Tendina etichetta="Periodo" valore={dateRange} onCambia={setDateRange} voci={PERIODI} />}
        numeri={isError ? [] : [
          { nome: "Esecuzioni totali", valore: totale, spiega: "Al massimo le ultime 50" },
          { nome: "Completate", valore: logs.filter((l) => l.status === "completed").length },
          { nome: "Fallite", valore: fallite, tono: fallite > 0 ? "critico" : undefined },
          { nome: "Sincronizzazioni", valore: logs.reduce((acc, l) => acc + (l.connections_synced || 0), 0) },
          { nome: "Riuscite", valore: `${riuscite}%`, tono: riuscite >= 90 ? undefined : riuscite >= 70 ? "attenzione" : "critico" },
        ]} />

      <BarraElenco label="Filtra le esecuzioni" destra={!isError && <Conteggio>{totale} {totale === 1 ? "esecuzione" : "esecuzioni"} (ultime 50)</Conteggio>}>
        <Tendina etichetta="Stato" valore={statusFilter} onCambia={setStatusFilter} voci={{ all: "Tutti gli stati", running: "In corso", completed: "Completati", failed: "Falliti" }} />
      </BarraElenco>

      <Elenco lettura={lettura} errore="Impossibile caricare i log di sincronizzazione." vuoto={totale === 0 && "Nessun log trovato"}>
        <ElencoTabella<(typeof logs)[number]> nome="Sincronizzazioni di Google Calendar" righe={logs} chiave={(l) => l.id}
          dettaglio={(l) => <EsitiPerUtente esiti={l.results as EsitoUtente[] | null} />}
          colonne={[
            { titolo: "Data avvio", cella: (l) => format(new Date(l.started_at), "dd/MM/yyyy HH:mm:ss"), classe: "tabular-nums" },
            { titolo: "Durata", cella: (l) => l.completed_at ? formatDistanceStrict(new Date(l.completed_at), new Date(l.started_at), { locale: it }) : "—", classe: "text-muted-foreground" },
            { titolo: "Stato", cella: (l) => <StatoSync stato={l.status} />, telefono: "destra" },
            { titolo: "Trovate", cella: (l) => l.connections_found, numero: true },
            { titolo: "Sincronizzate", cella: (l) => l.connections_synced, numero: true },
            { titolo: "Fallite", cella: (l) => l.connections_failed, numero: true },
            colonnaTesto("Errore", (l) => l.error_message),
          ]} />
      </Elenco>
    </>
  );
}

function EsitiPerUtente({ esiti }: { esiti: EsitoUtente[] | null }) {
  if (!esiti?.length) return <p className="py-1 text-xs text-muted-foreground">Nessun dettaglio disponibile</p>;
  return (
    <ul aria-label="Dettaglio per utente" className="max-w-2xl divide-y rounded-lg border bg-background text-xs">
      {esiti.map((r, i) => (
        <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 whitespace-normal px-3 py-1.5">
          <span className="font-medium">{(r.userId || r.user_id)?.slice(0, 8)}…</span>
          {r.error ? <span className="break-words text-destructive">{r.error}</span> : (
            <span className="tabular-nums text-muted-foreground">
              Letti {r.pull?.pulled ?? 0} · Creati {r.reconcile?.created ?? 0} · Aggiornati {r.reconcile?.updated ?? 0} · Rimossi {r.reconcile?.removed ?? 0}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

// ─── Eventi Stripe ───────────────────────────────────

function StripeEventsTab() {
  const [statusFilter, setStatusFilter] = useState<"all" | "processed" | "error" | "processing">("all");
  const [dateRange, setDateRange] = useState<DateRange>("week");

  const lettura = useQuery({
    queryKey: ["stripe-events-log", statusFilter, dateRange],
    queryFn: async () => {
      let query = (supabase as any)
        .from("stripe_events_log")
        .select("*")
        .order("processed_at", { ascending: false })
        .limit(100);

      if (statusFilter !== "all") query = query.eq("status", statusFilter);

      const { data, error } = await query.gte("processed_at", dal(dateRange));
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        stripe_event_id: string;
        event_type: string;
        company_id: string | null;
        status: string;
        error_message: string | null;
        processed_at: string;
      }>;
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const { data: events = [], isError, isFetching, refetch } = lettura;
  const errors = events.filter((e) => e.status === "error").length;

  return (
    <>
      <ComandiPagina azioni={<BottoneAggiorna onClick={() => void refetch()} inCorso={isFetching} />} />

      {errors > 0 && (
        <AvvisoErrori titolo={`${errors} ${errors === 1 ? "evento" : "eventi"} Stripe in errore`}>Verifica la configurazione del webhook Stripe.</AvvisoErrori>
      )}

      <BarraElenco label="Filtra gli eventi Stripe" destra={!isError && <Conteggio>{events.length} {events.length === 1 ? "evento" : "eventi"} (ultimi 100)</Conteggio>}>
        <Tendina etichetta="Stato" valore={statusFilter} onCambia={setStatusFilter} voci={{ all: "Tutti gli stati", processed: "Elaborati", error: "In errore", processing: "In elaborazione" }} />
        <Tendina etichetta="Periodo" valore={dateRange} onCambia={setDateRange} voci={PERIODI} />
      </BarraElenco>

      <Elenco lettura={lettura} errore="Impossibile caricare gli eventi Stripe." vuoto={events.length === 0 && "Nessun evento Stripe trovato"}>
        <ElencoTabella<(typeof events)[number]> nome="Eventi Stripe" righe={events} chiave={(e) => e.id} colonne={[
          { titolo: "Tipo evento", cella: (e) => e.event_type, classe: "font-mono text-xs" },
          { titolo: "Stripe ID", cella: (e) => `${e.stripe_event_id?.slice(0, 20)}…`, classe: "font-mono text-xs text-muted-foreground", suggerimento: (e) => e.stripe_event_id },
          {
            titolo: "Stato",
            cella: (e) => e.status === "error" ? <StatoTesto tono="errore">In errore</StatoTesto> : <StatoTesto>{e.status === "processed" ? "Elaborato" : e.status === "processing" ? "In elaborazione" : e.status}</StatoTesto>,
            telefono: "destra",
          },
          { titolo: "Data", cella: (e) => format(new Date(e.processed_at), "dd/MM HH:mm:ss"), classe: "tabular-nums text-muted-foreground" },
          colonnaTesto("Errore", (e) => e.error_message),
        ]} />
      </Elenco>
    </>
  );
}

// ─── Recupero pagamenti ──────────────────────────────

function DunningAttemptsTab() {
  const [statusFilter, setStatusFilter] = useState<"all" | "sent" | "failed">("all");
  const [dateRange, setDateRange] = useState<DateRange>("week");

  const lettura = useQuery({
    queryKey: ["dunning-log", statusFilter, dateRange],
    queryFn: async () => {
      let query = (supabase as any)
        .from("dunning_attempts")
        .select("*, companies(name)")
        .order("sent_at", { ascending: false })
        .limit(100);

      if (statusFilter !== "all") query = query.eq("status", statusFilter);

      const { data, error } = await query.gte("sent_at", dal(dateRange));
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        company_id: string;
        dunning_day: string;
        status: string;
        sent_at: string | null;
        retry_count: number;
        permanently_failed: boolean;
        error_message: string | null;
        companies?: { name: string } | null;
      }>;
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
  const { data: attempts = [], isError, isFetching, refetch } = lettura;
  const permanentFails = attempts.filter((a) => a.permanently_failed).length;

  return (
    <>
      <ComandiPagina azioni={<BottoneAggiorna onClick={() => void refetch()} inCorso={isFetching} />} />

      {permanentFails > 0 && (
        <AvvisoErrori titolo={`${permanentFails} email ${permanentFails === 1 ? "fallita" : "fallite"} definitivamente`}>
          <Link to="/admin/dunning" className="underline">Vai al recupero pagamenti</Link> per intervenire manualmente.
        </AvvisoErrori>
      )}

      <BarraElenco label="Filtra i tentativi" destra={!isError && <Conteggio>{attempts.length} {attempts.length === 1 ? "tentativo" : "tentativi"} (ultimi 100)</Conteggio>}>
        <Tendina etichetta="Stato" valore={statusFilter} onCambia={setStatusFilter} voci={{ all: "Tutti gli stati", sent: "Inviato", failed: "Fallito" }} />
        <Tendina etichetta="Periodo" valore={dateRange} onCambia={setDateRange} voci={PERIODI} />
      </BarraElenco>

      <Elenco lettura={lettura} errore="Impossibile caricare i tentativi di recupero." vuoto={attempts.length === 0 && "Nessun tentativo di recupero trovato"}>
        <ElencoTabella<(typeof attempts)[number]> nome="Tentativi di recupero pagamenti" righe={attempts} chiave={(a) => a.id} colonne={[
          { titolo: "Azienda", cella: (a) => a.companies?.name ?? a.company_id.slice(0, 8), classe: "max-w-64 truncate", suggerimento: (a) => a.companies?.name },
          { titolo: "Tipo email", cella: (a) => a.dunning_day, classe: "font-mono text-xs text-muted-foreground" },
          {
            titolo: "Stato",
            cella: (a) => a.permanently_failed || a.status === "failed"
              ? <StatoTesto tono="errore">{a.permanently_failed ? "Fallito definitivamente" : "Fallito"}</StatoTesto>
              : <StatoTesto>{a.status === "sent" ? "Inviato" : a.status}</StatoTesto>,
            telefono: "destra",
          },
          { titolo: "Inviato", cella: (a) => a.sent_at ? format(new Date(a.sent_at), "dd/MM HH:mm", { locale: it }) : "—", classe: "tabular-nums text-muted-foreground" },
          { titolo: "Tentativi", cella: (a) => a.retry_count > 0 ? a.retry_count : "—", numero: true },
          colonnaTesto("Errore", (a) => a.error_message),
        ]} />
      </Elenco>
    </>
  );
}

function AvvisoErrori({ titolo, children }: { titolo: string; children: ReactNode }) {
  return (
    <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle className="text-sm leading-snug">{titolo}</AlertTitle>
      <AlertDescription className="text-xs">{children}</AlertDescription>
    </Alert>
  );
}
