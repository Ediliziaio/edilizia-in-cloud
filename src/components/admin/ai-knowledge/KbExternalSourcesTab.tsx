/**
 * Pagine pubbliche rilette da sole a intervalli (aliquote, codici tributo, contributi, bonus): se il testo cambia, il
 * vecchio documento viene chiuso e ne nasce uno nuovo (`kb-sync-external-sources`).
 */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { PlayCircle, RefreshCw } from "lucide-react";

interface SourceStatus {
  id: string;
  name: string;
  url: string;
  scrape_strategy: string;
  frequency_hours: number;
  enabled: boolean;
  last_synced_at: string | null;
  last_change_detected_at: string | null;
  last_status: string;
  consecutive_errors: number;
  target_doc_id: string | null;
  target_language: string;
  target_category_path: string | null;
  target_doc_title: string | null;
  target_last_verified_at: string | null;
  target_valid_until: string | null;
  schedule_status: "never_synced" | "overdue" | "on_schedule";
  drift_severity: "critical" | "warning" | "info" | "stale" | "ok";
}

interface SyncResultItem {
  source_id: string;
  source_name: string;
  status: "no_change" | "changed" | "error" | "skipped";
  hash?: string;
  new_doc_id?: string;
  replaced_doc_id?: string;
  error?: string;
  content_chars?: number;
  duration_ms: number;
}

const FRESCHEZZA: Record<SourceStatus["drift_severity"], { nome: string; tono: TonoNumero }> = {
  critical: { nome: "Grave", tono: "critico" },
  warning: { nome: "Da guardare", tono: "attenzione" },
  info: { nome: "Da sapere", tono: "neutro" },
  stale: { nome: "Vecchia", tono: "attenzione" },
  ok: { nome: "A posto", tono: "buono" },
};

const ESITI: Record<string, { nome: string; tono: TonoNumero }> = {
  ok: { nome: "Riuscita", tono: "buono" },
  no_change: { nome: "Nessuna novità", tono: "neutro" },
  changed: { nome: "Aggiornata", tono: "buono" },
  error: { nome: "Errore", tono: "critico" },
  never_run: { nome: "Mai letta", tono: "attenzione" },
  skipped: { nome: "Saltata", tono: "spento" },
};
const Esito = ({ codice }: { codice: string }) => <Stato tono={ESITI[codice]?.tono}>{ESITI[codice]?.nome ?? codice}</Stato>;

function formatRelative(iso: string | null): string {
  if (!iso) return "mai";
  const d = new Date(iso);
  const diffMs = Date.now() - d.getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return "ora";
  if (min < 60) return `${min} min fa`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} ore fa`;
  const days = Math.floor(h / 24);
  if (days < 30) return `${days} giorni fa`;
  return d.toLocaleDateString("it-IT");
}

export function KbExternalSourcesTab() {
  const qc = useQueryClient();
  const [lastRunResults, setLastRunResults] = useState<SyncResultItem[] | null>(null);

  const { data: sources, isLoading, error } = useQuery({
    queryKey: ["admin-kb-ext-sources"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_kb_external_sources_status")
        .select("*")
        .order("drift_severity", { ascending: true })
        .order("last_synced_at", { ascending: true, nullsFirst: true });
      if (error) throw error;
      return (data ?? []) as SourceStatus[];
    },
  });

  const syncMutation = useMutation({
    mutationFn: async (vars: { sourceId?: string; dryRun: boolean }) => {
      const body: Record<string, unknown> = { dry_run: vars.dryRun };
      if (vars.sourceId) body.source_id = vars.sourceId;
      const { data, error } = await supabase.functions.invoke("kb-sync-external-sources", {
        body,
      });
      if (error) throw error;
      return data as { processed: number; changed: number; errors: number; results: SyncResultItem[] };
    },
    onSuccess: (data, vars) => {
      setLastRunResults(data.results ?? []);
      qc.invalidateQueries({ queryKey: ["admin-kb-ext-sources"] });
      qc.invalidateQueries({ queryKey: ["admin-kb-quality"] });
      const msg = vars.dryRun
        ? `${data.processed} fonti lette, ${data.changed} con novità. Niente è stato salvato.`
        : `${data.changed} aggiornate, ${data.errors} errori, ${data.processed} in tutto`;
      toast.success(vars.dryRun ? "Prova finita" : "Fonti aggiornate", { description: msg });
    },
    onError: (e) => {
      toast.error("Aggiornamento non riuscito", { description: String(e) });
    },
  });

  if (isLoading) return <Skeleton className="h-[400px]" />;
  const list = sources ?? [];

  const overdue = list.filter(s => s.schedule_status === "overdue").length;
  const errors = list.filter(s => s.consecutive_errors > 0).length;
  const totalChanged = list.filter(s => s.last_status === "changed").length;

  return (
    <>
      <ComandiPagina azioni={<>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} title="Legge le fonti e dice cosa è cambiato, senza salvare" onClick={() => syncMutation.mutate({ dryRun: true })} disabled={syncMutation.isPending}>
          <PlayCircle aria-hidden="true" />Prova senza salvare
        </Button>
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} title="Rilegge solo le fonti in scadenza" onClick={() => syncMutation.mutate({ dryRun: false })} disabled={syncMutation.isPending}>
          <RefreshCw aria-hidden="true" className={syncMutation.isPending ? "animate-spin" : undefined} />Rileggi le fonti
        </Button>
      </>} />
      {error && <Avviso critico>Non riesco a leggere le fonti: {(error as Error).message}</Avviso>}

      <NumeriPagina numeri={[
        { nome: "Fonti", valore: list.length },
        { nome: "In ritardo", valore: overdue, tono: overdue > 0 ? "attenzione" : "neutro" },
        { nome: "Con errori", valore: errors, tono: errors > 0 ? "critico" : "neutro" },
        { nome: "Aggiornate", valore: totalChanged, spiega: "Con novità all'ultima lettura" },
      ]} />

      {!!lastRunResults?.length && (
        <Riquadro titolo="Ultima lettura" pieno>
          <ElencoTabella
            nome="Esito dell'ultima lettura"
            righe={lastRunResults}
            chiave={(r) => r.source_id}
            colonne={[
              { titolo: "Fonte", cella: (r) => r.source_name },
              { titolo: "Esito", cella: (r) => <Esito codice={r.status} />, telefono: "destra" },
              { titolo: "Caratteri", numero: true, cella: (r) => r.content_chars ? r.content_chars.toLocaleString("it-IT") : "—" },
              { titolo: "Durata", numero: true, cella: (r) => `${r.duration_ms} ms` },
              { titolo: "Errore", cella: (r) => r.error || "—", classe: "max-w-80 truncate", suggerimento: (r) => r.error },
            ]}
          />
        </Riquadro>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {list.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">{error ? "Elenco non disponibile." : "Nessuna fonte esterna configurata: di solito ce ne sono 5, inserite alla creazione del database."}</p>
          ) : (
            <ElencoTabella
              nome="Fonti esterne"
              righe={list}
              chiave={(f) => f.id}
              colonne={[
                { titolo: "Fonte", cella: (f) => <a href={f.url} target="_blank" rel="noopener noreferrer" title={f.url} className="underline-offset-2 hover:underline">{f.name}</a>, classe: "max-w-72 truncate" },
                { titolo: "Stato", cella: (f) => f.enabled ? <Stato tono={FRESCHEZZA[f.drift_severity]?.tono}>{FRESCHEZZA[f.drift_severity]?.nome ?? f.drift_severity}</Stato> : <Stato tono="spento">Spenta</Stato>, telefono: "destra" },
                { titolo: "Ultimo esito", cella: (f) => <Esito codice={f.last_status} /> },
                { titolo: "Letta", cella: (f) => formatRelative(f.last_synced_at) },
                { titolo: "Ogni", numero: true, cella: (f) => `${f.frequency_hours} ore` },
                { titolo: "Ultima novità", cella: (f) => f.last_change_detected_at ? formatRelative(f.last_change_detected_at) : "—" },
                { titolo: "Errori di fila", numero: true, cella: (f) => f.consecutive_errors > 0 ? <span className="text-red-700">{f.consecutive_errors}</span> : 0 },
                { titolo: "Documento", cella: (f) => f.target_doc_title ?? <span className="text-orange-700">Non collegato</span>, classe: "max-w-64 truncate", suggerimento: (f) => f.target_doc_title },
                { titolo: "Categoria", cella: (f) => f.target_category_path ?? "—" },
                { titolo: "Lingua", cella: (f) => f.target_language },
                { titolo: "Lettura", cella: (f) => f.scrape_strategy, telefono: "no" },
              ]}
              comandi={(f) => (
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => syncMutation.mutate({ sourceId: f.id, dryRun: false })} disabled={syncMutation.isPending}>Rileggi</Button>
              )}
            />
          )}
        </CardContent>
      </Card>
    </>
  );
}
