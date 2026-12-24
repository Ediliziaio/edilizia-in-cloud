/**
 * Missioni degli agenti: numeri della settimana, elenco delle missioni con la sintesi di quella scelta, poi agenti,
 * strumenti e memorie. «Nuova missione» apre la finestra per scriverla; «Usa come base» la riapre già compilata.
 */
import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { PlayCircle, Target } from "lucide-react";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato, Valori } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import {
  AGENT_EXPERTISE, MAX_AGENTI_PER_MISSIONE, MISSION_TEMPLATES, RISCHI, STATI_MISSIONE, TASK_STATUS_LABELS,
  inferAgentKeysForObjective, getMissionPhase, buildMissionReadiness,
  getMissionEvidenceGate, getMissionActionGate, blackboardEntryToMemoryType,
} from "./shared";
import type {
  AgentRegistry, AgentMissionSummary, AgentTask, BlackboardEntry,
  AgentToolPermission, AgentMemoryItem, AgentEvaluation,
  AgentPerformance, AgentMissionHealth, AgentToolHealth,
} from "./shared";
import { messaggioErrore } from "@/lib/messaggioErrore";

const MODI: Record<AgentMissionSummary["mode"], string> = {
  solo: "Un agente", panel: "Insieme", debate: "A confronto", chain: "In catena", supervised_execution: "Con supervisione",
};
const COMPITI: Record<AgentRegistry["operating_mode"], string> = {
  coordination: "Coordinamento", planning: "Pianificazione", analysis: "Analisi", execution: "Esecuzione", verification: "Verifica",
};
const TIPI_MEMORIA: Record<AgentMemoryItem["memory_type"], string> = {
  fact: "Fatto", preference: "Preferenza", decision: "Decisione", pattern: "Pratica vincente", avoid: "Da evitare", playbook: "Procedura",
};
const STATI_MEMORIA = {
  suggested: { nome: "Da approvare", tono: "attenzione" }, active: { nome: "Attiva", tono: "buono" },
  rejected: { nome: "Rifiutata", tono: "critico" }, archived: { nome: "Archiviata", tono: "spento" },
} as const;
const TIPI_APPUNTO: Record<string, string> = {
  fact: "Fatto", insight: "Osservazione", risk: "Rischio", opportunity: "Opportunità", recommendation: "Azione", decision: "Decisione", question: "Domanda", source: "Fonte",
};

export function AgentsMissionTab() {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [mode, setMode] = useState<AgentMissionSummary["mode"]>("panel");
  const [selectedAgents, setSelectedAgents] = useState<string[]>([]);
  const [activeMissionId, setActiveMissionId] = useState<string | null>(null);
  const [scrivi, setScrivi] = useState(false);

  type LaunchMissionInput = {
    title?: string;
    objective?: string;
    mode?: AgentMissionSummary["mode"];
    selected_agents?: string[];
  };

  const agentsQuery = useQuery({
    queryKey: ["silvio-agent-registry"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_agent_registry" as never)
        .select("*")
        .order("sort_order" as never, { ascending: true });
      if (error) throw error;
      return (data ?? []) as AgentRegistry[];
    },
  });

  const toolPermissionsQuery = useQuery({
    queryKey: ["silvio-agent-tool-permissions"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_agent_tool_permissions" as never)
        .select("agent_key,tool_key,execution_mode,enabled")
        .eq("enabled" as never, true as never)
        .order("agent_key" as never, { ascending: true });
      if (error) throw error;
      return (data ?? []) as AgentToolPermission[];
    },
  });

  const memoryQuery = useQuery({
    queryKey: ["silvio-agent-memory-latest"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_agent_memory" as never)
        .select("*")
        .order("created_at" as never, { ascending: false })
        .limit(12);
      if (error) throw error;
      return (data ?? []) as AgentMemoryItem[];
    },
  });

  const performanceQuery = useQuery({
    queryKey: ["silvio-agent-performance"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_silvio_agent_performance" as never)
        .select("*")
        .order("tasks_failed" as never, { ascending: false })
        .limit(10);
      if (error) throw error;
      return (data ?? []) as AgentPerformance[];
    },
  });

  const missionHealthQuery = useQuery({
    queryKey: ["silvio-agent-mission-health"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_silvio_agent_mission_health" as never)
        .select("*")
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as AgentMissionHealth | null;
    },
  });

  const toolHealthQuery = useQuery({
    queryKey: ["silvio-agent-tool-health"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_silvio_agent_tool_health" as never)
        .select("*")
        .order("failed_calls_7d" as never, { ascending: false })
        .limit(6);
      if (error) throw error;
      return (data ?? []) as AgentToolHealth[];
    },
  });

  const missionsQuery = useQuery({
    queryKey: ["silvio-agent-missions"],
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("v_silvio_agent_mission_summary" as never)
        .select("*")
        .order("created_at" as never, { ascending: false })
        .limit(20);
      if (error) throw error;
      return (data ?? []) as AgentMissionSummary[];
    },
  });

  const missions = missionsQuery.data ?? [];
  const activeMission =
    missions.find((mission) => mission.id === activeMissionId) ??
    missions[0] ??
    null;

  const tasksQuery = useQuery({
    queryKey: ["silvio-agent-tasks", activeMission?.id],
    enabled: Boolean(activeMission?.id),
    refetchInterval:
      activeMission && ["planning", "running"].includes(activeMission.status)
        ? 5_000
        : false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_agent_tasks" as never)
        .select("*")
        .eq("mission_id" as never, activeMission!.id as never)
        .order("sort_order" as never, { ascending: true });
      if (error) throw error;
      return (data ?? []) as AgentTask[];
    },
  });

  const blackboardQuery = useQuery({
    queryKey: ["silvio-agent-blackboard", activeMission?.id],
    enabled: Boolean(activeMission?.id),
    refetchInterval:
      activeMission && ["planning", "running"].includes(activeMission.status)
        ? 5_000
        : false,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_agent_blackboard" as never)
        .select("*")
        .eq("mission_id" as never, activeMission!.id as never)
        .order("created_at" as never, { ascending: false })
        .limit(80);
      if (error) throw error;
      return (data ?? []) as BlackboardEntry[];
    },
  });

  const evaluationsQuery = useQuery({
    queryKey: ["silvio-agent-evaluations", activeMission?.id],
    enabled: Boolean(activeMission?.id),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("silvio_agent_evaluations" as never)
        .select("*")
        .eq("mission_id" as never, activeMission!.id as never)
        .order("created_at" as never, { ascending: false });
      if (error) throw error;
      return (data ?? []) as AgentEvaluation[];
    },
  });

  const launchMutation = useMutation({
    mutationFn: async (input?: LaunchMissionInput) => {
      const missionTitle = input?.title ?? title;
      const missionObjective = input?.objective ?? objective;
      const missionMode = input?.mode ?? mode;
      const missionAgents = input?.selected_agents ?? selectedAgents;
      const payload = {
        title: missionTitle.trim() || undefined,
        objective: missionObjective.trim(),
        mode: missionMode,
        max_agents: MAX_AGENTI_PER_MISSIONE,
        selected_agents: missionAgents.length > 0 ? missionAgents : undefined,
      };
      const { data, error } = await supabase.functions.invoke(
        "silvio-agent-orchestrator",
        {
          body: payload,
        },
      );
      if (error) throw error;
      return data as {
        mission_id?: string;
        next_action?: string;
        accepted?: boolean;
        status?: string;
      };
    },
    onSuccess: (data) => {
      toast.success(
        data?.accepted
          ? "Missione multi-agente avviata"
          : "Missione multi-agente completata",
        {
          description:
            data?.next_action ??
            "Gli agenti lavorano in background. La sintesi comparira appena pronta.",
        },
      );
      if (data?.mission_id) setActiveMissionId(data.mission_id);
      setScrivi(false);
      setObjective("");
      setTitle("");
      setSelectedAgents([]);
      queryClient.invalidateQueries({ queryKey: ["silvio-agent-missions"] });
      queryClient.invalidateQueries({ queryKey: ["silvio-agent-tasks"] });
      queryClient.invalidateQueries({ queryKey: ["silvio-agent-blackboard"] });
    },
    onError: (e) =>
      toast.error("Missione non avviata", {
        description:
          e instanceof Error
            ? e.message
            : "Controlla permessi, obiettivo e connessione Supabase.",
      }),
  });

  const resolveMissionMutation = useMutation({
    mutationFn: async ({
      missionId,
      resolution,
    }: {
      missionId: string;
      resolution: "approved" | "rejected";
    }) => {
      const { error } = await supabase.rpc(
        "silvio_agent_resolve_mission" as never,
        {
          p_mission_id: missionId,
          p_resolution: resolution,
          p_note: null,
        } as never,
      );
      if (error) throw error;
    },
    onSuccess: (_, { resolution }) => {
      toast.success(
        resolution === "approved"
          ? "Missione approvata"
          : "Missione archiviata",
      );
      queryClient.invalidateQueries({ queryKey: ["silvio-agent-missions"] });
      queryClient.invalidateQueries({ queryKey: ["silvio-agent-evaluations"] });
    },
    onError: (e) =>
      toast.error("Errore revisione missione", { description: String(e) }),
  });

  const updateMemoryMutation = useMutation({
    mutationFn: async ({
      id,
      status,
    }: {
      id: string;
      status: "active" | "rejected";
    }) => {
      const { error } = await supabase
        .from("silvio_agent_memory" as never)
        .update({
          memory_status: status,
          enabled: status === "active",
          updated_at: new Date().toISOString(),
        } as never)
        .eq("id" as never, id as never);
      if (error) throw error;
    },
    onSuccess: (_, { status }) => {
      toast.success(
        status === "active"
          ? "Memoria agente attivata"
          : "Memoria agente rifiutata",
      );
      queryClient.invalidateQueries({
        queryKey: ["silvio-agent-memory-latest"],
      });
    },
    onError: (e) =>
      toast.error("Errore memoria agente", { description: String(e) }),
  });

  const saveBlackboardMemoryMutation = useMutation({
    mutationFn: async (entry: BlackboardEntry) => {
      const memoryType = blackboardEntryToMemoryType(entry.entry_type);
      const agentKey = entry.agent_key ?? "planner_agent";
      const content = `${entry.title}: ${entry.content}`.trim().slice(0, 900);
      const { error } = await supabase
        .from("silvio_agent_memory" as never)
        .insert({
          agent_key: agentKey,
          memory_type: memoryType,
          content,
          source: "blackboard_manual_save",
          source_mission_id: entry.mission_id,
          confidence: entry.confidence ?? 0.75,
          memory_status: "active",
          enabled: true,
        } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Memoria agente salvata");
      queryClient.invalidateQueries({
        queryKey: ["silvio-agent-memory-latest"],
      });
    },
    onError: (e) =>
      toast.error("Memoria non salvata", {
        description: messaggioErrore(e),
      }),
  });

  const agents = (agentsQuery.data ?? []).filter(
    (agent) => agent.agent_key !== "silvio_coordinator",
  );
  const enabledAgents = agents.filter((agent) => agent.enabled);
  const tasks = tasksQuery.data ?? [];
  const blackboard = blackboardQuery.data ?? [];
  const evaluations = evaluationsQuery.data ?? [];
  const latestEvaluation = evaluations[0];
  const memoryItems = memoryQuery.data ?? [];
  const missionHealth = missionHealthQuery.data;
  const performanceRows = performanceQuery.data ?? [];
  const toolHealthRows = toolHealthQuery.data ?? [];
  const toolsByAgent = (toolPermissionsQuery.data ?? []).reduce<
    Record<string, AgentToolPermission[]>
  >((acc, permission) => {
    acc[permission.agent_key] = [
      ...(acc[permission.agent_key] ?? []),
      permission,
    ];
    return acc;
  }, {});
  const routingAgentKeys = useMemo(() => {
    if (selectedAgents.length > 0) return selectedAgents;
    return inferAgentKeysForObjective(objective, enabledAgents);
  }, [enabledAgents, objective, selectedAgents]);
  const routingAgents = routingAgentKeys
    .map((agentKey) =>
      enabledAgents.find((agent) => agent.agent_key === agentKey),
    )
    .filter((agent): agent is AgentRegistry => Boolean(agent));
  const routingModeLabel =
    selectedAgents.length > 0 ? "scelti da te" : "scelti da Silvio";
  const missionReadiness = useMemo(
    () => buildMissionReadiness(objective, routingAgents.length),
    [objective, routingAgents.length],
  );
  const canLaunchMission =
    missionReadiness.blockers.length === 0 && !launchMutation.isPending;
  const missionProgress =
    activeMission && activeMission.tasks_count > 0
      ? Math.round(
          (activeMission.completed_tasks_count / activeMission.tasks_count) *
            100,
        )
      : 0;
  const nomeAgente = (chiave: string | null) => (chiave ? agents.find((a) => a.agent_key === chiave)?.display_name ?? chiave : "—");
  const missionPhase =
    activeMission !== null ? getMissionPhase(activeMission, tasks) : null;
  const evidenceStats = {
    facts: blackboard.filter((entry) => entry.entry_type === "fact").length,
    insights: blackboard.filter((entry) => entry.entry_type === "insight")
      .length,
    risks: blackboard.filter((entry) => entry.entry_type === "risk").length,
    actions: blackboard.filter(
      (entry) => entry.entry_type === "recommendation",
    ).length,
  };
  const missionEvidenceGate = getMissionEvidenceGate(blackboard);
  const missionActionGate = getMissionActionGate(blackboard);

  const applyTemplate = (template: (typeof MISSION_TEMPLATES)[number]) => {
    setTitle(template.title);
    setObjective(template.objective);
    setMode(template.mode);
    setSelectedAgents(template.agents);
  };

  const handleMissionAsBase = (mission: AgentMissionSummary) => {
    setTitle(`Copia: ${mission.title}`);
    setObjective(mission.objective);
    setMode(mission.mode);
    setSelectedAgents(
      mission.selected_agents
        .filter((agentKey) => agentKey !== "silvio_coordinator")
        .slice(0, MAX_AGENTI_PER_MISSIONE),
    );
    setScrivi(true);
  };

  const rerunMissionWithMoreEvidence = (mission: AgentMissionSummary) => {
    const agentKeys = mission.selected_agents
      .filter((agentKey) => agentKey !== "silvio_coordinator")
      .slice(0, MAX_AGENTI_PER_MISSIONE);
    launchMutation.mutate({
      title: `Verifica prove: ${mission.title}`.slice(0, 120),
      mode: mission.mode,
      selected_agents: agentKeys,
      objective: [
        "Rilancia questa missione concentrandoti SOLO su prove, rischi e punti deboli della sintesi precedente.",
        `Obiettivo originale: ${mission.objective}`,
        mission.summary_md
          ? `Sintesi precedente da verificare:\n${mission.summary_md.slice(0, 1800)}`
          : "Sintesi precedente non disponibile.",
        "Output richiesto: evidenze verificate, assunzioni da non trattare come fatti, P0/P1/P2 e una sola prossima azione. Se mancano dati, chiedi il dato preciso.",
      ].join("\n\n"),
    });
  };

  const toggleAgent = (agentKey: string) => {
    setSelectedAgents((current) => {
      if (current.includes(agentKey))
        return current.filter((key) => key !== agentKey);
      if (current.length >= MAX_AGENTI_PER_MISSIONE) {
        toast.info("Massimo 5 agenti per missione");
        return current;
      }
      return [...current, agentKey];
    });
  };

  const perAgente = (chiave: string) => performanceRows.find((r) => r.agent_key === chiave);
  const quando = (data: string) => format(new Date(data), "dd MMM HH:mm", { locale: it });
  const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(0)}%`);

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuova missione", breve: "Nuova", onClick: () => setScrivi(true) }} />
      <NumeriPagina titolo="Ultimi 7 giorni" inAttesa={missionHealthQuery.isLoading} errore={missionHealthQuery.isError} numeri={[
        { nome: "Attive ora", valore: missionHealth?.active_missions ?? 0 },
        { nome: "Da rivedere", valore: missionHealth?.waiting_approval_missions ?? 0, tono: missionHealth?.waiting_approval_missions ? "attenzione" : "neutro" },
        { nome: "Fallite", valore: missionHealth?.failed_missions_7d ?? 0, tono: missionHealth?.failed_missions_7d ? "critico" : "neutro" },
        { nome: "Costo", valore: `$${Number(missionHealth?.total_cost_usd_7d ?? 0).toFixed(3)}` },
      ]} />

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {missionsQuery.isLoading ? (
            <div className="space-y-2 p-4"><Skeleton className="h-10" /><Skeleton className="h-10" /></div>
          ) : missions.length === 0 ? (
            <StatoVuoto icona={Target} titolo="Nessuna missione ancora avviata" testo="Con «Nuova missione» scegli gli agenti e l'obiettivo: la sintesi compare qui." />
          ) : (
            <ElencoTabella
              nome="Missioni recenti"
              righe={missions}
              chiave={(m) => m.id}
              scelta={activeMission?.id}
              onRiga={(m) => setActiveMissionId(m.id)}
              colonne={[
                { titolo: "Missione", cella: (m) => <button type="button" className="text-left underline-offset-2 hover:underline" onClick={() => setActiveMissionId(m.id)}>{m.title}</button> },
                { titolo: "Stato", cella: (m) => <Stato tono={STATI_MISSIONE[m.status]?.tono}>{STATI_MISSIONE[m.status]?.nome ?? m.status}</Stato>, telefono: "destra" },
                { titolo: "Obiettivo", cella: (m) => m.objective, classe: "max-w-md truncate", suggerimento: (m) => m.objective, telefono: "no" },
                { titolo: "Lavoro", cella: (m) => MODI[m.mode] ?? m.mode },
                { titolo: "Contributi", numero: true, cella: (m) => `${m.completed_tasks_count}/${m.tasks_count}` },
                { titolo: "Rischi", numero: true, cella: (m) => m.risks_count > 0 ? <span className="text-orange-700">{m.risks_count}</span> : "0" },
                { titolo: "Avviata", cella: (m) => quando(m.created_at) },
              ]}
            />
          )}
        </CardContent>
      </Card>

      {activeMission && missionPhase && (
        <Riquadro
          titolo={activeMission.title}
          nota={activeMission.objective}
          azioni={
            <>
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} title="Riapre la finestra con titolo, obiettivo e agenti di questa missione" onClick={() => handleMissionAsBase(activeMission)}>Usa come base</Button>
              <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} title="Chiede più prove agli stessi agenti"
                disabled={launchMutation.isPending || !["completed", "waiting_approval", "failed"].includes(activeMission.status)}
                onClick={() => rerunMissionWithMoreEvidence(activeMission)}>
                {launchMutation.isPending ? "Avvio…" : "Rilancia prove"}
              </Button>
            </>
          }
        >
          <p className="text-xs"><Stato tono={missionPhase.tono} className="whitespace-normal">{missionPhase.label}</Stato> <span className="text-muted-foreground">{missionPhase.description}</span></p>
          <Valori voci={[
            { nome: "Avanzamento", valore: `${missionProgress}%` },
            { nome: "Lavoro", valore: MODI[activeMission.mode] ?? activeMission.mode },
            { nome: "Fiducia", valore: pct(activeMission.confidence) },
            { nome: "Fatti", valore: evidenceStats.facts },
            { nome: "Osservazioni", valore: evidenceStats.insights },
            { nome: "Rischi", valore: evidenceStats.risks, tono: evidenceStats.risks ? "attenzione" : "neutro" },
            { nome: "Azioni", valore: evidenceStats.actions },
          ]} />
          {activeMission.status === "waiting_approval" && (
            <Avviso azioni={
              <div className="flex gap-1.5">
                <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={resolveMissionMutation.isPending} onClick={() => resolveMissionMutation.mutate({ missionId: activeMission.id, resolution: "rejected" })}>Archivia</Button>
                <Button size="sm" variant="outline" className="h-7 text-xs" disabled={resolveMissionMutation.isPending} onClick={() => resolveMissionMutation.mutate({ missionId: activeMission.id, resolution: "approved" })}>Approva sintesi</Button>
              </div>
            }>
              Non è un errore: Silvio ha completato l'analisi, ma ha rilevato rischi, assunzioni o prove insufficienti. Puoi approvarla come decisione valida oppure archiviarla.
            </Avviso>
          )}
          {latestEvaluation && (
            <p className="text-xs">
              <Stato tono={latestEvaluation.verdict === "pass" ? "buono" : "attenzione"}>
                Controllo qualità: {latestEvaluation.verdict === "pass" ? "superato" : latestEvaluation.verdict === "blocked" ? "bloccato" : "da correggere"}
              </Stato>
              <span className="text-muted-foreground">
                {" "}· rischio di informazioni inventate: {RISCHI[latestEvaluation.hallucination_risk].nome.toLowerCase()}
                {latestEvaluation.needs_human_approval && " · serve la tua revisione"}
                {latestEvaluation.notes && <span className="block whitespace-pre-wrap break-words">{latestEvaluation.notes}</span>}
              </span>
            </p>
          )}
          {(missionEvidenceGate || missionActionGate) && (
            <div className="space-y-1 text-xs text-muted-foreground">
              <p>
                {missionEvidenceGate && <Stato tono={missionEvidenceGate.hasCredibleEvidence ? "buono" : "attenzione"}>{missionEvidenceGate.hasCredibleEvidence ? "Prove sufficienti" : "Prove deboli"}</Stato>}
                {missionActionGate?.rewritten && " · prossima azione riscritta in modo concreto"}
              </p>
              {missionEvidenceGate && missionEvidenceGate.unsupportedClaims.length > 0 && <p>Numeri senza una fonte verificata: <strong className="text-orange-700">{missionEvidenceGate.unsupportedClaims.slice(0, 6).join(" · ")}</strong></p>}
              {missionActionGate?.originalNextAction && <p>Azione originale troppo generica: {missionActionGate.originalNextAction}</p>}
            </div>
          )}
          {activeMission.summary_md ? (
            <div className="whitespace-pre-wrap break-words rounded-lg bg-muted/40 p-3 text-sm">{activeMission.summary_md}</div>
          ) : activeMission.last_error ? (
            <Avviso critico>{activeMission.last_error}</Avviso>
          ) : (
            <Skeleton className="h-20" />
          )}
          {activeMission.next_action && <p className="text-sm"><strong>Prossimo passo:</strong> {activeMission.next_action}</p>}

          <div className="-mx-3 border-t sm:-mx-4">
            <h4 className="px-3 pt-3 text-xs font-semibold sm:px-4">Contributi degli agenti</h4>
            {tasksQuery.isLoading ? <Skeleton className="m-4 h-16" /> : tasks.length === 0 ? <p className="px-3 py-3 text-xs text-muted-foreground sm:px-4">Nessun contributo ancora.</p> : (
              <ElencoTabella
                nome="Contributi degli agenti"
                righe={tasks}
                chiave={(t) => t.id}
                colonne={[
                  { titolo: "Agente", cella: (t) => nomeAgente(t.agent_key) },
                  { titolo: "Stato", cella: (t) => <Stato tono={STATI_MISSIONE[t.status]?.tono}>{TASK_STATUS_LABELS[t.status] ?? t.status}</Stato>, telefono: "destra" },
                  { titolo: "Contributo", cella: (t) => t.error_message ? <span className="text-red-700"><TestoLungo testo={t.error_message} className="md:max-w-72 xl:max-w-2xl" /></span> : <TestoLungo testo={t.output_md} className="md:max-w-72 xl:max-w-2xl" />, telefono: "intera" },
                ]}
              />
            )}
          </div>
          <div className="-mx-3 border-t sm:-mx-4">
            <h4 className="px-3 pt-3 text-xs font-semibold sm:px-4">Appunti condivisi</h4>
            {blackboardQuery.isLoading ? <Skeleton className="m-4 h-16" /> : blackboard.length === 0 ? <p className="px-3 py-3 text-xs text-muted-foreground sm:px-4">Nessun appunto in questa missione.</p> : (
              <ElencoTabella
                nome="Appunti condivisi"
                righe={blackboard}
                chiave={(e) => e.id}
                colonne={[
                  { titolo: "Titolo", cella: (e) => e.title },
                  { titolo: "Tipo", cella: (e) => <Stato tono={e.entry_type === "risk" ? "attenzione" : "neutro"}>{TIPI_APPUNTO[e.entry_type] ?? e.entry_type}</Stato>, telefono: "destra" },
                  { titolo: "Contenuto", cella: (e) => <TestoLungo testo={e.content} className="md:max-w-72 xl:max-w-xl" />, telefono: "intera" },
                  { titolo: "Agente", cella: (e) => nomeAgente(e.agent_key) },
                  { titolo: "Fiducia", numero: true, cella: (e) => pct(e.confidence) },
                ]}
                comandi={(e) => ["fact", "insight", "risk", "recommendation", "decision"].includes(e.entry_type) && (
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={saveBlackboardMemoryMutation.isPending} onClick={() => saveBlackboardMemoryMutation.mutate(e)}>Salva in memoria</Button>
                )}
              />
            )}
          </div>
        </Riquadro>
      )}

      <Riquadro titolo="Agenti" nota="Quanto lavorano e dove inciampano." pieno>
        {agentsQuery.isLoading || performanceQuery.isLoading ? <Skeleton className="m-4 h-24" /> : (
          <ElencoTabella
            nome="Agenti"
            righe={enabledAgents}
            chiave={(a) => a.agent_key}
            colonne={[
              { titolo: "Agente", cella: (a) => a.display_name },
              { titolo: "Rischio", cella: (a) => <Stato tono={RISCHI[a.risk_level].tono}>{RISCHI[a.risk_level].nome}</Stato>, telefono: "destra" },
              { titolo: "Compito", cella: (a) => COMPITI[a.operating_mode] ?? a.operating_mode },
              { titolo: "Cosa fa", cella: (a) => <TestoLungo testo={a.mission} />, telefono: "intera" },
              { titolo: "Falliti", numero: true, cella: (a) => { const n = perAgente(a.agent_key)?.tasks_failed ?? 0; return n ? <span className="text-red-700">{n}</span> : 0; } },
              { titolo: "Da rivedere", numero: true, cella: (a) => perAgente(a.agent_key)?.approval_required_count ?? 0 },
              { titolo: "Strumenti", cella: (a) => <TestoLungo testo={(toolsByAgent[a.agent_key] ?? []).map((t) => t.tool_key).join(", ") || "Nessuno attivo"} className="md:max-w-72" />, telefono: "no" },
              { titolo: "Assistenti", cella: (a) => <TestoLungo testo={a.persona_keys.join(", ")} className="md:max-w-56" />, telefono: "no" },
              { titolo: "Codice", cella: (a) => a.agent_key, telefono: "no" },
            ]}
          />
        )}
      </Riquadro>

      <Riquadro titolo="Strumenti usati negli ultimi 7 giorni" pieno>
        {toolHealthQuery.isLoading ? <Skeleton className="m-4 h-16" /> : toolHealthRows.length === 0 ? <p className="px-4 py-4 text-xs text-muted-foreground">Nessuna chiamata recente.</p> : (
          <ElencoTabella
            nome="Strumenti degli agenti"
            righe={toolHealthRows}
            chiave={(t) => t.tool_name}
            colonne={[
              { titolo: "Strumento", cella: (t) => t.tool_name },
              { titolo: "Chiamate", numero: true, cella: (t) => t.total_calls_7d },
              { titolo: "Fallite", numero: true, cella: (t) => t.failed_calls_7d > 0 ? <span className="text-red-700">{t.failed_calls_7d}</span> : 0 },
              { titolo: "Le più lente (ms)", numero: true, cella: (t) => Number(t.p95_duration_ms ?? 0).toFixed(0) },
            ]}
          />
        )}
      </Riquadro>

      <Riquadro titolo="Memoria degli agenti" nota="Le missioni propongono cosa ricordare: attiva solo ciò che è vero." pieno>
        {memoryQuery.isLoading ? <Skeleton className="m-4 h-16" /> : memoryItems.length === 0 ? (
          <p className="px-4 py-4 text-xs text-muted-foreground">Nessuna memoria ancora. Le missioni generano suggerimenti da approvare.</p>
        ) : (
          <ElencoTabella
            nome="Memoria degli agenti"
            righe={memoryItems}
            chiave={(m) => m.id}
            colonne={[
              { titolo: "Contenuto", cella: (m) => <TestoLungo testo={m.content} className="max-md:whitespace-normal md:max-w-72 xl:max-w-xl" /> },
              { titolo: "Agente", cella: (m) => nomeAgente(m.agent_key) },
              { titolo: "Tipo", cella: (m) => TIPI_MEMORIA[m.memory_type] ?? m.memory_type },
              { titolo: "Stato", cella: (m) => <Stato tono={STATI_MEMORIA[m.memory_status]?.tono}>{STATI_MEMORIA[m.memory_status]?.nome ?? m.memory_status}</Stato>, telefono: "destra" },
            ]}
            comandi={(m) => m.memory_status === "suggested" && (
              <>
                <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-red-700" disabled={updateMemoryMutation.isPending} onClick={() => updateMemoryMutation.mutate({ id: m.id, status: "rejected" })}>Rifiuta</Button>
                <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={updateMemoryMutation.isPending} onClick={() => updateMemoryMutation.mutate({ id: m.id, status: "active" })}>Attiva</Button>
              </>
            )}
          />
        )}
      </Riquadro>

      <Dialog open={scrivi} onOpenChange={setScrivi}>
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nuova missione</DialogTitle>
            <DialogDescription>Silvio sceglie gli agenti, raccoglie i contributi e produce una sintesi unica con prove, rischi e una sola prossima azione. Se le prove sono deboli, la sintesi aspetta la tua revisione.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-xs font-medium">Parti da un modello <span className="font-normal text-muted-foreground">(sceglie già obiettivo e agenti)</span></p>
              <div className="flex flex-wrap gap-1.5">
                {MISSION_TEMPLATES.map((template) => <Button key={template.id} type="button" size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => applyTemplate(template)}>{template.label}</Button>)}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_180px]">
              <div className="space-y-1">
                <Label htmlFor="missione-titolo" className="text-xs">Titolo</Label>
                <Input id="missione-titolo" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Es. Piano crescita Q2" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Come lavorano</Label>
                <Select value={mode} onValueChange={(value) => setMode(value as AgentMissionSummary["mode"])}>
                  <SelectTrigger aria-label="Come lavorano gli agenti"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(["panel", "debate", "chain", "supervised_execution"] as const).map((m) => <SelectItem key={m} value={m}>{MODI[m]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label htmlFor="missione-obiettivo" className="text-xs">Obiettivo</Label>
              <Textarea id="missione-obiettivo" value={objective} onChange={(event) => setObjective(event.target.value)} placeholder="Scrivi il problema o l'obiettivo." rows={5} className="text-base md:text-sm" />
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className={objective.trim().length < 10 ? "text-orange-700" : ""}>{objective.trim().length < 10 ? "Scrivi almeno 10 caratteri per avviare." : "Obiettivo valido."}</span>
                <span>{objective.trim().length} caratteri</span>
              </div>
            </div>
            <div className="space-y-1 rounded-lg border p-3 text-xs">
              <p className="font-medium">Qualità della richiesta: <Stato tono={missionReadiness.score >= 80 ? "buono" : missionReadiness.score >= 60 ? "neutro" : "attenzione"}>{missionReadiness.label} · {missionReadiness.score}%</Stato></p>
              <ul className="space-y-0.5 text-muted-foreground">
                {missionReadiness.strengths.slice(0, 2).map((item) => <li key={item}>{item}</li>)}
                {missionReadiness.blockers.map((item) => <li key={item} className="text-red-700">{item}</li>)}
                {missionReadiness.warnings.slice(0, 3).map((item) => <li key={item} className="text-orange-700">{item}</li>)}
                {missionReadiness.metricSignals.length > 0 && <li>Numeri da verificare: {missionReadiness.metricSignals.join(" · ")}</li>}
              </ul>
            </div>
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium">Agenti ({routingAgents.length}/{MAX_AGENTI_PER_MISSIONE}) <span className="font-normal text-muted-foreground">· {routingModeLabel}, il controllo qualità c'è sempre</span></span>
                {selectedAgents.length > 0 && <Button type="button" variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setSelectedAgents([])}>Scegli tu, Silvio</Button>}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {enabledAgents.map((agent) => {
                  const scelto = selectedAgents.includes(agent.agent_key);
                  const previsto = routingAgentKeys.includes(agent.agent_key);
                  return (
                    <Button key={agent.agent_key} type="button" size="sm" variant="outline" aria-pressed={scelto} title={AGENT_EXPERTISE[agent.agent_key] ?? COMPITI[agent.operating_mode]} onClick={() => toggleAgent(agent.agent_key)}
                      className={cn(BOTTONE_SECONDARIO, previsto && "border-orange-300 bg-orange-50 text-orange-800")}>
                      {agent.display_name}
                    </Button>
                  );
                })}
              </div>
              {routingAgents.length === 0
                ? <p className="text-xs text-muted-foreground">Scrivi un obiettivo o scegli un modello per vedere gli agenti coinvolti.</p>
                : <p className="text-xs text-muted-foreground">{routingAgents.map((a) => `${a.display_name}: ${AGENT_EXPERTISE[a.agent_key] ?? COMPITI[a.operating_mode]}`).join(" · ")}</p>}
              {enabledAgents.length > MAX_AGENTI_PER_MISSIONE && <p className="text-xs text-muted-foreground">Al massimo {MAX_AGENTI_PER_MISSIONE} agenti insieme: per un'analisi completa crea due missioni.</p>}
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setScrivi(false)}>Annulla</Button>
            <Button size="sm" onClick={() => launchMutation.mutate(undefined)} disabled={!canLaunchMission}>
              <PlayCircle className={cn("mr-1.5 h-4 w-4", launchMutation.isPending && "animate-pulse")} />
              {launchMutation.isPending ? "Avvio missione..." : missionReadiness.blockers.length > 0 ? "Completa la richiesta" : `Avvia con ${routingAgents.length || 0} agenti`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
