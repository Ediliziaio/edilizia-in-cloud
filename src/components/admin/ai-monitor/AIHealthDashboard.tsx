/** Salute dell'AI: missioni della settimana, lavoro di ogni agente, strumenti, ultime analisi di apprendimento. */
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Skeleton } from "@/components/ui/skeleton";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { NumeriPagina } from "@/components/admin/NumeriPagina";

interface MissionHealth {
  active_missions: number;
  waiting_approval_missions: number;
  failed_missions_7d: number;
  missions_7d: number;
  avg_completed_seconds_7d: number;
  total_cost_usd_7d: number;
  total_tokens_7d: number;
}

interface AgentPerf {
  agent_key: string;
  display_name: string;
  enabled: boolean;
  tasks_total: number;
  tasks_completed: number;
  tasks_failed: number;
  avg_seconds: number;
  qa_blocked_count: number;
}

interface ToolHealth {
  tool_name: string;
  total_calls_7d: number;
  failed_calls_7d: number;
  blocked_calls_7d: number;
  avg_duration_ms: number;
  p95_duration_ms: number;
  last_error_message: string | null;
}

// Colonne REALI di silvio_self_improvement_log (migration 20260509090000):
// run_at/ok/duration_ms — prima si leggevano ran_at/status/cost_usd
// (inesistenti) → query in errore 42703 e pannello sempre "vuoto".
interface LearningLog {
  id: string;
  run_at: string;
  ok: boolean;
  gold_added: number;
  avoid_added: number;
  promoted_to_memory: number;
  duration_ms: number | null;
}

export function AIHealthDashboard() {
  const { data: missionHealth, isLoading: loadingMission } = useQuery({
    queryKey: ["ai-health-missions"],
    queryFn: async (): Promise<MissionHealth | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("v_silvio_agent_mission_health")
        .select("*")
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    staleTime: 60 * 1000,
  });

  const { data: agentPerf = [], isLoading: loadingAgents } = useQuery({
    queryKey: ["ai-health-agents"],
    queryFn: async (): Promise<AgentPerf[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("v_silvio_agent_performance")
        .select("*")
        .order("tasks_total", { ascending: false });
      if (error) throw error;
      return (data ?? []) as AgentPerf[];
    },
    staleTime: 60 * 1000,
  });

  const { data: toolHealth = [], isLoading: loadingTools } = useQuery({
    queryKey: ["ai-health-tools"],
    queryFn: async (): Promise<ToolHealth[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("v_silvio_agent_tool_health")
        .select("*")
        .order("total_calls_7d", { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as ToolHealth[];
    },
    staleTime: 60 * 1000,
  });

  const { data: learning = [], isLoading: loadingLearning } = useQuery({
    queryKey: ["ai-health-learning"],
    queryFn: async (): Promise<LearningLog[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("silvio_self_improvement_log")
        .select("id, run_at, ok, gold_added, avoid_added, promoted_to_memory, duration_ms")
        .order("run_at", { ascending: false })
        .limit(8);
      if (error) throw error;
      return (data ?? []) as LearningLog[];
    },
    staleTime: 60 * 1000,
  });

  const numero = (n: number | null | undefined) => n?.toFixed(0) ?? "—";
  return (
    <>
      <NumeriPagina titolo="Missioni, 7 giorni" inAttesa={loadingMission} numeri={[
        { nome: "Attive ora", valore: missionHealth?.active_missions ?? "—" },
        { nome: "Da approvare", valore: missionHealth?.waiting_approval_missions ?? "—", tono: missionHealth?.waiting_approval_missions ? "attenzione" : "neutro" },
        { nome: "Fallite", valore: missionHealth ? `${missionHealth.failed_missions_7d} su ${missionHealth.missions_7d}` : "—", tono: missionHealth?.failed_missions_7d ? "critico" : "neutro" },
        { nome: "Costo", valore: missionHealth ? `${missionHealth.total_cost_usd_7d?.toFixed(2).replace(".", ",")} $` : "—" },
      ]} />
      <p className="px-1 text-xs text-muted-foreground">
        Missioni e coda si gestiscono in <Link to="/admin/ai?tab=agents" className="font-medium text-foreground underline underline-offset-2">Operativo</Link>, i costi azienda per azienda in <Link to="/admin/ai?section=monitor&tab=usage" className="font-medium text-foreground underline underline-offset-2">Consumi e costi</Link>.
      </p>

      <Riquadro titolo="Agenti" pieno>
        {loadingAgents ? <Skeleton className="m-4 h-24" /> : agentPerf.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nessun agente ha ancora lavorato.</p> : (
          <ElencoTabella
            nome="Lavoro degli agenti"
            righe={agentPerf}
            chiave={(a) => a.agent_key}
            colonne={[
              { titolo: "Agente", cella: (a) => a.display_name },
              { titolo: "Stato", cella: (a) => <Stato tono={a.enabled ? "buono" : "spento"}>{a.enabled ? "Attivo" : "Spento"}</Stato>, telefono: "destra" },
              { titolo: "Compiti", numero: true, cella: (a) => a.tasks_total },
              { titolo: "Fatti", numero: true, cella: (a) => a.tasks_completed },
              { titolo: "Falliti", numero: true, cella: (a) => a.tasks_failed > 0 ? <span className="text-red-700">{a.tasks_failed}</span> : 0 },
              { titolo: "Fermati dal controllo", numero: true, cella: (a) => a.qa_blocked_count > 0 ? <span className="text-orange-700">{a.qa_blocked_count}</span> : 0 },
              { titolo: "Durata media (s)", numero: true, cella: (a) => numero(a.avg_seconds) },
            ]}
          />
        )}
      </Riquadro>

      <Riquadro titolo="Strumenti" nota="I 20 più usati negli ultimi 7 giorni." pieno>
        {loadingTools ? <Skeleton className="m-4 h-24" /> : toolHealth.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nessuno strumento usato di recente.</p> : (
          <ElencoTabella
            nome="Strumenti degli agenti"
            righe={toolHealth}
            chiave={(t) => t.tool_name}
            colonne={[
              { titolo: "Strumento", cella: (t) => t.tool_name },
              { titolo: "Chiamate", numero: true, cella: (t) => t.total_calls_7d },
              { titolo: "Fallite", numero: true, cella: (t) => {
                const quota = t.total_calls_7d > 0 ? (t.failed_calls_7d / t.total_calls_7d) * 100 : 0;
                return <Stato tono={quota > 10 ? "critico" : "neutro"}>{t.failed_calls_7d}{quota > 0 ? ` (${quota.toFixed(0)}%)` : ""}</Stato>;
              } },
              { titolo: "Tempo medio (ms)", numero: true, cella: (t) => numero(t.avg_duration_ms) },
              { titolo: "Le più lente (ms)", numero: true, cella: (t) => numero(t.p95_duration_ms) },
              { titolo: "Ultimo errore", cella: (t) => t.last_error_message ? <TestoLungo testo={t.last_error_message} /> : "—" },
            ]}
          />
        )}
      </Riquadro>

      <Riquadro titolo="Apprendimento" nota="Le ultime 8 analisi." pieno>
        {loadingLearning ? <Skeleton className="m-4 h-24" /> : learning.length === 0 ? <p className="px-4 py-4 text-sm text-muted-foreground">Nessuna analisi ancora eseguita.</p> : (
          <ElencoTabella
            nome="Ultime analisi di apprendimento"
            righe={learning}
            chiave={(l) => l.id}
            colonne={[
              { titolo: "Data", cella: (l) => new Date(l.run_at).toLocaleString("it-IT") },
              { titolo: "Esito", cella: (l) => <Stato tono={l.ok ? "buono" : "critico"}>{l.ok ? "Riuscita" : "Errore"}</Stato>, telefono: "destra" },
              { titolo: "Esempi utili", numero: true, cella: (l) => `+${l.gold_added}` },
              { titolo: "Da evitare", numero: true, cella: (l) => `+${l.avoid_added}` },
              { titolo: "In memoria", numero: true, cella: (l) => l.promoted_to_memory },
              { titolo: "Durata", numero: true, cella: (l) => l.duration_ms != null ? `${Math.round(l.duration_ms / 1000)} s` : "—" },
            ]}
          />
        )}
      </Riquadro>
    </>
  );
}
