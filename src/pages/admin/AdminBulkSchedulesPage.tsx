/**
 * I messaggi programmati (automation_flows con bulk_trigger_config) di tutte le aziende: filtri per azienda e stato,
 * ultima esecuzione (bulk_scheduler_runs), pausa ed eliminazione. Si creano dentro l'azienda, in Automazioni.
 */
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { toast } from "sonner";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { CalendarClock, Loader2, Pause, Play, Trash2 } from "lucide-react";

interface BulkFlow {
  id: string;
  name: string;
  description: string | null;
  status: "draft" | "published" | "archived";
  company_id: string;
  created_at: string;
  updated_at: string;
  bulk_trigger_config: {
    cron: string;
    timezone?: string;
    target: { type: string; value: string | null };
    channels: Array<{ type: string }>;
    template: { mode: "static" | "ai_generated"; body?: string; ai_prompt?: string };
    last_run_at: string | null;
    next_run_at: string | null;
  };
}

interface BulkRun {
  id: string;
  flow_id: string;
  company_id: string;
  scheduled_for: string;
  started_at: string;
  finished_at: string | null;
  targets_resolved: number;
  sent_ok: number;
  sent_failed: number;
  channel_breakdown: Record<string, number>;
  status: "running" | "success" | "partial" | "failed";
  error_summary: string | null;
  metadata?: { pending?: number; uncertain?: number };
}

interface CompanyLite { id: string; name: string }

const STATI = { published: "Attivo", draft: "In bozza", archived: "Archiviato" } as const;
const ESITI = {
  running: { testo: "In corso", tono: "neutro" },
  success: { testo: "Completato", tono: "buono" },
  partial: { testo: "Parziale", tono: "attenzione" },
  failed: { testo: "Con errori", tono: "critico" },
} as const;

const dataOra = (quando: string) => new Date(quando).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" });

const GIORNI = ["Ogni domenica", "Ogni lunedì", "Ogni martedì", "Ogni mercoledì", "Ogni giovedì", "Ogni venerdì", "Ogni sabato"];
/** «0 8 * * 1» → «Ogni lunedì alle 08:00». Gli orari particolari restano come sono scritti. */
function orarioInParole(cron: string): string {
  const m = /^(\d{1,2}) (\d{1,2}) (\*|\d{1,2}) \* (\*|1-5|[0-6])$/.exec(cron.trim());
  if (!m || (m[3] !== "*" && m[4] !== "*")) return cron;
  const quando = m[3] !== "*" ? `Il ${m[3]} del mese` : m[4] === "*" ? "Ogni giorno" : m[4] === "1-5" ? "Dal lunedì al venerdì" : GIORNI[Number(m[4])];
  return `${quando} alle ${m[2].padStart(2, "0")}:${m[1].padStart(2, "0")}`;
}

export default function AdminBulkSchedulesPage() {
  const qc = useQueryClient();
  const confirm = useConfirm();
  const [filterCompany, setFilterCompany] = useState<string>("all");
  const [filterStatus, setFilterStatus] = useState<string>("published");

  // Companies
  const { data: companies = [] } = useQuery({
    queryKey: ["admin-bulk-companies"],
    queryFn: async (): Promise<CompanyLite[]> => {
      const { data } = await supabase.from("companies").select("id, name").order("name");
      return (data ?? []) as CompanyLite[];
    },
    staleTime: 10 * 60 * 1000,
  });

  // Flows con bulk_trigger_config
  const { data: flows = [], isLoading, isError, refetch } = useQuery({
    queryKey: ["admin-bulk-flows", filterCompany, filterStatus],
    queryFn: async (): Promise<BulkFlow[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let q = (supabase as any)
        .from("automation_flows")
        .select("id, name, description, status, company_id, created_at, updated_at, bulk_trigger_config")
        .not("bulk_trigger_config", "is", null)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false });
      if (filterCompany !== "all") q = q.eq("company_id", filterCompany);
      if (filterStatus !== "all") q = q.eq("status", filterStatus);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as BulkFlow[];
    },
  });

  // Ultime run di tutti i flow filtrati
  const flowIds = useMemo(() => flows.map((f) => f.id), [flows]);
  const { data: runs = [] } = useQuery({
    queryKey: ["admin-bulk-runs", flowIds],
    enabled: flowIds.length > 0,
    queryFn: async (): Promise<BulkRun[]> => {
      const { data } = await supabase
        .from("bulk_scheduler_runs")
        .select("id, flow_id, company_id, scheduled_for, started_at, finished_at, targets_resolved, sent_ok, sent_failed, channel_breakdown, status, error_summary, metadata")
        .in("flow_id", flowIds)
        .order("started_at", { ascending: false })
        .limit(50);
      return (data ?? []) as BulkRun[];
    },
  });

  // Lookup company name + last run by flow_id
  const companyNameById = useMemo(() => {
    const m = new Map<string, string>();
    companies.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [companies]);

  const lastRunByFlow = useMemo(() => {
    const m = new Map<string, BulkRun>();
    for (const r of runs) {
      if (!m.has(r.flow_id)) m.set(r.flow_id, r);
    }
    return m;
  }, [runs]);

  // Stats aggregate
  const stats = useMemo(() => {
    const totalFlows = flows.length;
    const published = flows.filter((f) => f.status === "published").length;
    const companiesActive = new Set(flows.map((f) => f.company_id)).size;
    const lastRunsAll = runs.slice(0, 20);
    const totalSent = lastRunsAll.reduce((s, r) => s + r.sent_ok, 0);
    const totalFailed = lastRunsAll.reduce((s, r) => s + r.sent_failed, 0);
    return { totalFlows, published, companiesActive, totalSent, totalFailed };
  }, [flows, runs]);

  // Mutations
  const toggleMut = useMutation({
    mutationFn: async ({ id, newStatus }: { id: string; newStatus: string }) => {
      const { error } = await supabase
        .from("automation_flows")
        .update({ status: newStatus })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Stato aggiornato");
      void qc.invalidateQueries({ queryKey: ["admin-bulk-flows"] });
    },
    onError: (e: Error) => toast.error("Errore", { description: e.message }),
  });

  const deleteMut = useMutation({
    mutationFn: async (id: string) => {
      // Nel cestino delle automazioni, come «Elimina» nella lista.
      const { error } = await supabase.from("automation_flows").update({ deleted_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Messaggio programmato spostato nel cestino", { description: "Si ripristina da Automazioni → Cestino." });
      void qc.invalidateQueries({ queryKey: ["admin-bulk-flows"] });
    },
    onError: (e: Error) => toast.error("Errore", { description: e.message }),
  });

  const incerti = (r?: BulkRun) => r?.metadata?.uncertain ?? 0;
  /** Una cifra dell'ultima esecuzione; il trattino se non ce n'è una. */
  const cifra = (f: BulkFlow, conta: (r: BulkRun) => number, tono: "critico" | "attenzione" | "neutro" = "neutro") => {
    const run = lastRunByFlow.get(f.id);
    if (!run) return "—";
    const n = conta(run);
    return n > 0 && tono !== "neutro" ? <Stato tono={tono}>{n}</Stato> : n;
  };

  const cambiaStato = async (f: BulkFlow) => {
    const attivo = f.status === "published";
    const azienda = companyNameById.get(f.company_id) ?? "questa azienda";
    if (await confirm({
      title: `${attivo ? "Fermare" : "Riattivare"} «${f.name}»?`,
      description: attivo ? `Vale solo per ${azienda}: il messaggio non parte più finché non lo riattivi.` : `Vale solo per ${azienda}: il messaggio riprende a partire da solo, ai destinatari scelti.`,
      confirmLabel: attivo ? "Ferma" : "Riattiva",
    })) toggleMut.mutate({ id: f.id, newStatus: attivo ? "draft" : "published" });
  };

  const elimina = async (f: BulkFlow) => {
    if (await confirm({
      title: `Eliminare "${f.name}"?`,
      description: "Non parte più. Va nel cestino dell'azienda e si ripristina da Automazioni → Cestino.",
      confirmLabel: "Elimina",
      variant: "destructive",
    })) {
      deleteMut.mutate(f.id);
    }
  };

  return (
    <PaginaAzienda titolo="Messaggi programmati" icona={CalendarClock}>
      <NumeriPagina inAttesa={isLoading} numeri={[
        { nome: "Messaggi", valore: stats.totalFlows, dettaglio: `${stats.published} attivi` },
        { nome: "Aziende", valore: stats.companiesActive, dettaglio: `su ${companies.length} totali` },
        { nome: "Inviati", valore: stats.totalSent, spiega: "Nelle ultime 20 esecuzioni" },
        { nome: "Falliti", valore: stats.totalFailed, spiega: "Nelle ultime 20 esecuzioni", tono: stats.totalFailed > 0 ? "critico" : undefined },
      ]} />
      <p className="text-xs text-muted-foreground">I messaggi di tutte le aziende. Per crearne uno si entra nell&apos;azienda e si usa Automazioni.</p>

      <BarraElenco label="Filtri messaggi programmati">
        <Select value={filterCompany} onValueChange={setFilterCompany}>
          <SelectTrigger className={`${TENDINA_STATO_BARRA} max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:shrink`} aria-label="Azienda"><SelectValue placeholder="Tutte le aziende" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutte le aziende ({companies.length})</SelectItem>
            {companies.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterStatus} onValueChange={setFilterStatus}>
          <SelectTrigger className={`${TENDINA_STATO_BARRA} max-sm:w-auto max-sm:min-w-0 max-sm:flex-1 max-sm:shrink`} aria-label="Stato"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti gli stati</SelectItem>
            <SelectItem value="published">Attivi</SelectItem>
            <SelectItem value="draft">In bozza</SelectItem>
            <SelectItem value="archived">Archiviati</SelectItem>
          </SelectContent>
        </Select>
      </BarraElenco>

      {isError ? (
        <Avviso critico azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => void refetch()}>Riprova</Button>}>Non riesco a leggere i messaggi programmati.</Avviso>
      ) : isLoading ? (
        <div className="flex justify-center py-12"><Loader2 aria-label="Caricamento" className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : (
        <Card className="overflow-hidden">
          <CardContent className="p-0">
            {flows.length === 0 ? <StatoVuoto icona={CalendarClock} titolo="Nessun messaggio programmato attivo con questi filtri" /> : (
              <ElencoTabella<BulkFlow>
                nome="Messaggi programmati"
                righe={flows}
                chiave={(f) => f.id}
                colonne={[
                  { titolo: "Messaggio", classe: "max-w-64 truncate", suggerimento: (f) => f.description || f.name, cella: (f) => f.name },
                  { titolo: "Stato", telefono: "destra", cella: (f) => <Stato tono={f.status === "published" ? "buono" : "spento"}>{STATI[f.status] ?? f.status}</Stato> },
                  { titolo: "Azienda", classe: "max-w-56 truncate", suggerimento: (f) => companyNameById.get(f.company_id), cella: (f) => companyNameById.get(f.company_id) ?? f.company_id.slice(0, 8) },
                  { titolo: "Prossima", cella: (f) => f.bulk_trigger_config.next_run_at ? dataOra(f.bulk_trigger_config.next_run_at) : "—" },
                  { titolo: "Ultima", cella: (f) => { const run = lastRunByFlow.get(f.id); return run ? dataOra(run.started_at) : "—"; } },
                  { titolo: "Esito", suggerimento: (f) => lastRunByFlow.get(f.id)?.error_summary, cella: (f) => { const run = lastRunByFlow.get(f.id); return run ? <Stato tono={ESITI[run.status].tono}>{ESITI[run.status].testo}</Stato> : "—"; } },
                  { titolo: "Inviati", numero: true, cella: (f) => cifra(f, (r) => r.sent_ok) },
                  { titolo: "Falliti", numero: true, cella: (f) => cifra(f, (r) => Math.max(0, r.sent_failed - incerti(r)), "critico") },
                  { titolo: "In attesa", numero: true, cella: (f) => cifra(f, (r) => r.metadata?.pending ?? 0) },
                  { titolo: "Da verificare", numero: true, cella: (f) => cifra(f, incerti, "attenzione") },
                  { titolo: "Canali", cella: (f) => f.bulk_trigger_config.channels.map((c) => c.type).join(", ") || "—" },
                  { titolo: "Destinatari", cella: (f) => { const { type, value } = f.bulk_trigger_config.target; return type === "role" ? `Ruolo: ${value}` : type; } },
                  { titolo: "Testo", cella: (f) => f.bulk_trigger_config.template.mode === "ai_generated" ? "AI" : "Fisso" },
                  { titolo: "Orario", suggerimento: (f) => f.bulk_trigger_config.cron, cella: (f) => orarioInParole(f.bulk_trigger_config.cron) },
                ]}
                comandi={(f) => {
                  const attivo = f.status === "published";
                  return (
                    <>
                      <Button size="icon" variant="ghost" className="h-8 w-8" title={attivo ? "Disabilita" : "Riabilita"} aria-label={`${attivo ? "Disabilita" : "Riabilita"} ${f.name}`}
                        onClick={() => void cambiaStato(f)}>
                        {attivo ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" title="Elimina" aria-label={`Elimina ${f.name}`} onClick={() => void elimina(f)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </>
                  );
                }}
              />
            )}
          </CardContent>
        </Card>
      )}
    </PaginaAzienda>
  );
}
