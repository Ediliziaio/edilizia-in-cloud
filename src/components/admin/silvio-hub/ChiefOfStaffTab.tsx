/** Coordinatore: riepilogo del giorno, segnali sopra soglia, esperimenti di crescita, obiettivi permanenti. */
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { formatEuro } from "@/lib/formatEuro";
import { inferAgentsForMetric, RISCHI } from "./shared";
import type {
  ChiefBrief,
  StrategicObjective,
  MonitorEvent,
  GrowthExperiment,
} from "./shared";

const STATI_ESPERIMENTO: Record<GrowthExperiment["status"], { nome: string; tono: TonoNumero }> = {
  suggested: { nome: "Proposto", tono: "attenzione" },
  approved: { nome: "Approvato", tono: "neutro" },
  running: { nome: "In corso", tono: "neutro" },
  completed: { nome: "Concluso", tono: "buono" },
  rejected: { nome: "Rifiutato", tono: "spento" },
  archived: { nome: "Archiviato", tono: "spento" },
};
const LIVELLI = { low: "Basso", medium: "Medio", high: "Alto" } as const;
const CADENZE: Record<StrategicObjective["cadence"], string> = { daily: "Ogni giorno", weekly: "Ogni settimana", monthly: "Ogni mese" };

export function ChiefOfStaffTab() {
  const queryClient = useQueryClient();

  const briefsQuery = useQuery({
    queryKey: ["silvio-chief-briefs"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_chief_of_staff_briefs" as never)
        .select("*")
        .order("for_date" as never, { ascending: false })
        .limit(10);
      if (error) throw error;
      return (data ?? []) as ChiefBrief[];
    },
  });

  const objectivesQuery = useQuery({
    queryKey: ["silvio-strategic-objectives"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_strategic_objectives" as never)
        .select("*")
        .eq("enabled" as never, true as never)
        .order("priority" as never, { ascending: true });
      if (error) throw error;
      return (data ?? []) as StrategicObjective[];
    },
  });

  const monitorEventsQuery = useQuery({
    queryKey: ["silvio-monitor-events"],
    refetchInterval: 20_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_monitor_events" as never)
        .select("*")
        .in("status" as never, ["open", "acknowledged"] as never)
        .order("created_at" as never, { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as MonitorEvent[];
    },
  });

  const experimentsQuery = useQuery({
    queryKey: ["silvio-growth-experiments"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_growth_experiments" as never)
        .select("*")
        .order("created_at" as never, { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as GrowthExperiment[];
    },
  });

  const runChiefMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke(
        "silvio-chief-of-staff",
        {
          body: { force: true, generate_experiments: true },
        },
      );
      if (error) throw error;
      return data as {
        next_action?: string;
        monitor_events_triggered?: number;
        experiments_suggested?: number;
      };
    },
    onSuccess: (data) => {
      toast.success("Riepilogo aggiornato", {
        description:
          data?.next_action ?? "Riepilogo, segnali ed esperimenti aggiornati",
      });
      queryClient.invalidateQueries({ queryKey: ["silvio-chief-briefs"] });
      queryClient.invalidateQueries({
        queryKey: ["silvio-strategic-objectives"],
      });
      queryClient.invalidateQueries({ queryKey: ["silvio-monitor-events"] });
      queryClient.invalidateQueries({
        queryKey: ["silvio-growth-experiments"],
      });
    },
    onError: (e) =>
      toast.error("Riepilogo non aggiornato", { description: String(e) }),
  });

  const updateExperimentMutation = useMutation({
    mutationFn: async ({
      id,
      status,
    }: {
      id: string;
      status: GrowthExperiment["status"];
    }) => {
      const { error } = await supabase.rpc(
        "silvio_update_experiment_status" as never,
        {
          p_experiment_id: id,
          p_status: status,
          p_result_summary: null,
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: (_, { status }) => {
      toast.success(`Esperimento: ${STATI_ESPERIMENTO[status].nome.toLowerCase()}`);
      queryClient.invalidateQueries({
        queryKey: ["silvio-growth-experiments"],
      });
    },
    onError: (e) =>
      toast.error("Errore esperimento", { description: String(e) }),
  });

  const updateMonitorMutation = useMutation({
    mutationFn: async ({
      id,
      status,
    }: {
      id: string;
      status: MonitorEvent["status"];
    }) => {
      const { error } = await supabase
        .from("silvio_monitor_events" as never)
        .update({
          status,
          resolved_at:
            status === "resolved" || status === "dismissed"
              ? new Date().toISOString()
              : null,
        } as never)
        .eq("id" as never, id as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Segnale aggiornato");
      queryClient.invalidateQueries({ queryKey: ["silvio-monitor-events"] });
    },
    onError: (e) => toast.error("Segnale non aggiornato", { description: String(e) }),
  });

  const launchChiefMissionMutation = useMutation({
    mutationFn: async ({
      title,
      objective,
      selected_agents,
    }: {
      title: string;
      objective: string;
      selected_agents: string[];
    }) => {
      const { data, error } = await supabase.functions.invoke(
        "silvio-agent-orchestrator",
        {
          body: {
            title,
            objective,
            mode: "panel",
            priority: "high",
            selected_agents,
          },
        },
      );
      if (error) throw error;
      return data as {
        mission_id?: string;
        accepted?: boolean;
        next_action?: string;
      };
    },
    onSuccess: (data) => {
      toast.success("Missione Silvio avviata", {
        description:
          data?.next_action ??
          "Gli agenti stanno lavorando sul punto operativo.",
      });
      queryClient.invalidateQueries({ queryKey: ["silvio-agent-missions"] });
    },
    onError: (e) =>
      toast.error("Errore avvio missione", { description: String(e) }),
  });

  const briefs = briefsQuery.data ?? [];
  const latestBrief = briefs[0];
  const objectives = objectivesQuery.data ?? [];
  const monitorEvents = monitorEventsQuery.data ?? [];
  const experiments = experimentsQuery.data ?? [];
  const metrics = (latestBrief?.snapshot?.metrics ?? {}) as Record<
    string,
    unknown
  >;

  const numero = (chiave: string) => Number(metrics[chiave] ?? 0);
  const missione = (input: { title: string; objective: string; selected_agents: string[] }) => (
    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" title="Avvia una missione degli agenti su questo punto" disabled={launchChiefMissionMutation.isPending} onClick={() => launchChiefMissionMutation.mutate(input)}>Missione</Button>
  );

  return (
    <>
      <ComandiPagina azioni={<BottoneAggiorna etichetta={runChiefMutation.isPending ? "Analisi in corso…" : "Rigenera ora"} inCorso={runChiefMutation.isPending} onClick={() => runChiefMutation.mutate()} />} />
      {latestBrief && (
        <NumeriPagina titolo={`Al ${format(new Date(latestBrief.for_date), "d MMMM", { locale: it })}`} numeri={[
          { nome: "Ricavo mensile", valore: formatEuro(numero("mrr_eur")) },
          { nome: "Paganti", valore: numero("companies_paying") },
          { nome: "Non pagano", valore: numero("companies_unpaid"), tono: numero("companies_unpaid") ? "attenzione" : "neutro" },
          { nome: "AI nel mese", valore: formatEuro(numero("ai_cost_mtd_eur")) },
          { nome: "Richieste aperte", valore: numero("open_tickets_total") },
          { nome: "Contatti caldi", valore: numero("hot_leads_returned") },
        ]} />
      )}

      <Riquadro
        titolo="Riepilogo del giorno"
        nota={latestBrief && `${format(new Date(latestBrief.for_date), "dd MMM yyyy", { locale: it })}${latestBrief.generated_by ? ` · ${latestBrief.generated_by}` : ""} · costo ${Number(latestBrief.generation_cost_usd ?? 0).toLocaleString("it-IT", { maximumFractionDigits: 4 })} $`}
      >
        {briefsQuery.isLoading ? (
          <Skeleton className="h-24" />
        ) : !latestBrief ? (
          <p className="text-sm text-muted-foreground">Nessun riepilogo ancora. Con «Rigenera ora» crei il primo.</p>
        ) : (
          <>
            <div className="whitespace-pre-wrap break-words text-sm">{latestBrief.summary_md}</div>
            {latestBrief.next_action && <p className="text-sm"><strong>Prossimo passo:</strong> {latestBrief.next_action}</p>}
          </>
        )}
      </Riquadro>

      <Riquadro titolo="Segnali sopra soglia" pieno>
        {monitorEventsQuery.isLoading ? <Skeleton className="m-4 h-16" /> : monitorEvents.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nessun segnale aperto.</p> : (
          <ElencoTabella
            nome="Segnali sopra soglia"
            righe={monitorEvents}
            chiave={(e) => e.id}
            colonne={[
              { titolo: "Segnale", cella: (e) => e.title },
              { titolo: "Gravità", cella: (e) => <Stato tono={RISCHI[e.severity].tono}>{RISCHI[e.severity].nome}</Stato>, telefono: "destra" },
              { titolo: "Valore", numero: true, cella: (e) => e.metric_value?.toLocaleString("it-IT") ?? "—" },
              { titolo: "Soglia", numero: true, cella: (e) => e.threshold_value?.toLocaleString("it-IT") ?? "—" },
              { titolo: "Cosa succede", cella: (e) => <TestoLungo testo={e.summary} />, telefono: "intera" },
              { titolo: "Misura", cella: (e) => e.metric_key, telefono: "no" },
            ]}
            comandi={(e) => (
              <>
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={updateMonitorMutation.isPending || e.status === "acknowledged"} onClick={() => updateMonitorMutation.mutate({ id: e.id, status: "acknowledged" })}>{e.status === "acknowledged" ? "Già visto" : "Visto"}</Button>
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={updateMonitorMutation.isPending} onClick={() => updateMonitorMutation.mutate({ id: e.id, status: "resolved" })}>Risolto</Button>
                {missione({
                  title: `Monitor: ${e.title}`,
                  selected_agents: inferAgentsForMetric(e.metric_key),
                  objective: [
                    `Analizza e risolvi questo monitor Chief of Staff: ${e.title}.`,
                    `Sintesi: ${e.summary}.`,
                    `Metrica: ${e.metric_key}=${e.metric_value ?? "n/d"}, soglia=${e.threshold_value ?? "n/d"}.`,
                    "Produci cause probabili, rischi, piano P0/P1/P2 e prossima azione verificabile.",
                  ].join("\n"),
                })}
              </>
            )}
          />
        )}
      </Riquadro>

      <Riquadro titolo="Esperimenti" pieno>
        {experimentsQuery.isLoading ? <Skeleton className="m-4 h-16" /> : experiments.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nessun esperimento suggerito.</p> : (
          <ElencoTabella
            nome="Esperimenti di crescita"
            righe={experiments}
            chiave={(x) => x.id}
            colonne={[
              { titolo: "Esperimento", cella: (x) => x.title },
              { titolo: "Stato", cella: (x) => <Stato tono={STATI_ESPERIMENTO[x.status].tono}>{STATI_ESPERIMENTO[x.status].nome}</Stato>, telefono: "destra" },
              { titolo: "Priorità", cella: (x) => x.priority },
              { titolo: "Impatto", cella: (x) => LIVELLI[x.expected_impact] },
              { titolo: "Impegno", cella: (x) => LIVELLI[x.effort] },
              { titolo: "Ipotesi", cella: (x) => <TestoLungo testo={x.hypothesis} className="xl:max-w-64" />, telefono: "intera" },
              { titolo: "Responsabile", cella: (x) => x.owner_agent_key ?? "—", telefono: "no" },
              { titolo: "Misura", cella: (x) => x.metric_name ?? "—", telefono: "no" },
            ]}
            comandi={(x) => (
              <>
                {x.status === "suggested" && (
                  <>
                    <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-red-700" disabled={updateExperimentMutation.isPending} onClick={() => updateExperimentMutation.mutate({ id: x.id, status: "rejected" })}>Rifiuta</Button>
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={updateExperimentMutation.isPending} onClick={() => updateExperimentMutation.mutate({ id: x.id, status: "approved" })}>Approva</Button>
                  </>
                )}
                {x.status === "approved" && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={updateExperimentMutation.isPending} onClick={() => updateExperimentMutation.mutate({ id: x.id, status: "running" })}>Avvia</Button>}
                {["suggested", "approved", "running"].includes(x.status) && missione({
                  title: `Esperimento: ${x.title}`,
                  selected_agents: inferAgentsForMetric(x.metric_name ?? x.objective_key),
                  objective: [
                    `Trasforma questo esperimento Chief of Staff in un piano operativo multi-agente: ${x.title}.`,
                    `Ipotesi: ${x.hypothesis}`,
                    `Obiettivo: ${x.objective_key ?? "n/d"}; metrica: ${x.metric_name ?? "n/d"}.`,
                    `Impatto atteso: ${x.expected_impact}; effort: ${x.effort}; confidenza: ${x.confidence ?? "n/d"}.`,
                    "Produci step eseguibili, owner, metriche di successo e rischi prima dell'esecuzione.",
                  ].join("\n"),
                })}
              </>
            )}
          />
        )}
      </Riquadro>

      <Riquadro titolo="Obiettivi permanenti" pieno>
        {objectivesQuery.isLoading ? <Skeleton className="m-4 h-16" /> : objectives.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nessun obiettivo attivo.</p> : (
          <ElencoTabella
            nome="Obiettivi permanenti"
            righe={objectives}
            chiave={(o) => o.objective_key}
            colonne={[
              { titolo: "Obiettivo", cella: (o) => o.title },
              { titolo: "Priorità", cella: (o) => o.priority, telefono: "destra" },
              { titolo: "Descrizione", cella: (o) => <TestoLungo testo={o.description} className="md:max-w-72 xl:max-w-xl" />, telefono: "intera" },
              { titolo: "Frequenza", cella: (o) => CADENZE[o.cadence] ?? o.cadence },
              { titolo: "Misura", cella: (o) => o.target_metric ?? "—" },
              { titolo: "Valore", numero: true, cella: (o) => o.current_value?.toLocaleString("it-IT") ?? "—" },
              { titolo: "Responsabile", cella: (o) => o.owner_agent_key ?? "—", telefono: "no" },
              { titolo: "Codice", cella: (o) => o.objective_key, telefono: "no" },
            ]}
          />
        )}
      </Riquadro>
    </>
  );
}
