/**
 * CompanyAICockpit — embedded dentro /admin/aziende/:id come tab.
 *
 * Mostra per il SINGOLO cliente:
 *   - Profilo aggregate (50+ campi customer_profile)
 *   - Health history grafico (ultimi 30 giorni)
 *   - Recent events prodotto (ultimi 20)
 *   - Recent interactions omnichannel (ultimi 10)
 *   - Workflow runs su questo cliente
 *   - Quick actions: trigger Sofia kickoff, Elena health, Tommaso insight manuale
 */
import { useCompanyHealthScore } from "@/hooks/useHealthScores";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { cn } from "@/lib/utils";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { HealthScoreBadge } from "./HealthScoreBadge";
import { useCompanyPlanPriceOverride } from "@/hooks/useCompanyPlanPriceOverride";
import { getEffectiveMRR } from "@/lib/paymentStatus";
import { formatCurrency } from "@/lib/formatters";
import type { Company } from "@/types/auth";
import { useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Activity, Mail, Brain, Zap, Send } from "lucide-react";
import { useCustomerProfile, useCustomerContext, type CustomerProfile } from "@/lib/customer-os/customerProfile";
import { enqueueWorkflow, type WorkflowKey } from "@/lib/customer-os/workflowRunner";
import { format, formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";

interface Props {
  companyId: string;
  company?: Company;
  currentPlan?: { name?: string; price_monthly?: number } | null;
}

interface HealthSnapshot {
  snapshot_date: string;
  health_score: number;
  health_label: string;
}

interface WorkflowRun {
  id: string;
  workflow_key: string;
  status: string;
  started_at: string;
  completed_at: string | null;
  cost_usd: number | null;
  output: Record<string, unknown> | null;
  error_message: string | null;
}

export function CompanyAICockpit({ companyId, company, currentPlan }: Props) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: profile, isLoading: profileLoading } =
    useCustomerProfile(companyId);
  const { data: context, isLoading: contextLoading } =
    useCustomerContext(companyId);

  // Health history ultimi 30 giorni
  const { data: healthHistory = [] } = useQuery({
    queryKey: ["company-health-score-history", companyId],
    queryFn: async (): Promise<HealthSnapshot[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sp = supabase as any;
      const { data } = await sp
        .from("health_score_history")
        .select("calculated_at, score")
        .eq("company_id", companyId)
        .gte(
          "calculated_at",
          new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10),
        )
        .order("calculated_at", { ascending: true });
      return (data ?? []).map(
        (row: { calculated_at: string; score: number }) => ({
          snapshot_date: row.calculated_at,
          health_score: row.score,
          health_label:
            row.score >= 80
              ? "Sano"
              : row.score >= 50
                ? "A rischio"
                : "Critico",
        }),
      );
    },
    staleTime: 60_000,
  });

  // Workflow runs su questo cliente
  const { data: workflowRuns = [] } = useQuery({
    queryKey: ["company-workflow-runs", companyId],
    queryFn: async (): Promise<WorkflowRun[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sp = supabase as any;
      const { data } = await sp
        .from("customer_workflow_runs")
        .select(
          "id, workflow_key, status, started_at, completed_at, cost_usd, output, error_message",
        )
        .eq("company_id", companyId)
        .order("started_at", { ascending: false })
        .limit(15);
      return (data ?? []) as WorkflowRun[];
    },
    staleTime: 30_000,
  });

  const triggerMutation = useMutation({
    mutationFn: async (workflowKey: WorkflowKey) => {
      // Operatore reale nell'audit del workflow (prima era hardcoded "florin").
      const runId = await enqueueWorkflow(workflowKey, companyId, {
        triggered_manually_by: user?.email ?? user?.id ?? "super_admin",
      });
      if (!runId) throw new Error("Enqueue failed");
      return runId;
    },
    onSuccess: (runId, key) => {
      toast.success(`Workflow ${key} enqueued`, {
        description: `Run ID: ${runId.slice(0, 8)}…`,
      });
      qc.invalidateQueries({ queryKey: ["company-workflow-runs", companyId] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (profileLoading || contextLoading) {
    return (
      <Card><SchedaInAttesa /></Card>
    );
  }

  if (!profile) {
    return (
      <Card>
        <StatoVuoto icona={Brain} titolo="Customer OS non ancora popolato"
          testo="Il sistema agentico inizierà a tracciare dati appena gli eventi prodotto fluiscono. Attendere 24h dopo l'attivazione." />
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      <ProfileCard
        profile={profile}
        companyId={companyId}
        company={company}
        currentPlan={currentPlan}
      />

      <Tabs defaultValue="signals" className="space-y-3">
        <TabsList className="h-auto max-w-full justify-start overflow-x-auto bg-muted/50 p-0.5">
          <TabsTrigger value="signals" className="h-7 text-xs">Segnali AI</TabsTrigger>
          <TabsTrigger value="interactions" className="h-7 text-xs">Interazioni</TabsTrigger>
          <TabsTrigger value="events" className="h-7 text-xs">Eventi prodotto</TabsTrigger>
          <TabsTrigger value="workflows" className="h-7 text-xs">Workflow Run</TabsTrigger>
        </TabsList>

        <TabsContent value="signals" className="mt-0 space-y-3">
          <HealthHistoryChart history={healthHistory} />
          <QuickActions profile={profile} onTrigger={(key) => triggerMutation.mutate(key)} pending={triggerMutation.isPending} />
        </TabsContent>
        <TabsContent value="interactions" className="mt-0"><RecentInteractions interactions={context?.recent_interactions ?? []} /></TabsContent>
        <TabsContent value="events" className="mt-0"><RecentEvents events={context?.recent_events ?? []} /></TabsContent>
        <TabsContent value="workflows" className="mt-0"><WorkflowRunsList runs={workflowRuns} /></TabsContent>
      </Tabs>
    </div>
  );
}

// ─── Sub-components ─────────────────────────────────────────────────────

function ProfileCard({
  profile,
  companyId,
  company,
  currentPlan,
}: Props & { profile: CustomerProfile }) {
  const health = useCompanyHealthScore(companyId);
  const price = useCompanyPlanPriceOverride(companyId);
  const nominalPrice =
    price.data ?? currentPlan?.price_monthly ?? profile.plan_price_monthly ?? 0;
  const effectiveMrr = company ? getEffectiveMRR(company, nominalPrice) : null;
  const segnali = [
    health.data && health.data.score < 50 && { testo: "At-risk", rosso: true },
    profile.is_upsell_candidate && { testo: "Upsell candidate" },
    profile.angry_msgs_30d > 0 && { testo: `${profile.angry_msgs_30d} msg negativi ultimi 30gg`, rosso: true },
  ].filter((s): s is { testo: string; rosso?: boolean } => !!s);
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 p-3 text-sm">
        <div className="flex items-center gap-2" title="Stessa metrica del riepilogo azienda">
          <span className="text-muted-foreground">Health Score</span>
          {health.isError ? <p role="alert" className="text-destructive">Punteggio non disponibile</p>
            : health.isLoading ? <p>Caricamento…</p>
              : <HealthScoreBadge companyId={companyId} healthScore={health.data} />}
        </div>
        <p><span className="text-muted-foreground">Onboarding</span> <strong>{profile.onboarding_phase ?? "—"}</strong> · giorno {profile.days_since_signup}</p>
        <p><span className="text-muted-foreground">Engagement 30gg</span> <strong>{profile.login_count_30d} login · {profile.features_used_30d_count} feat</strong> · {profile.team_size} utenti team</p>
        <p><span className="text-muted-foreground">Piano</span> <strong>{currentPlan?.name ?? profile.plan_name ?? "—"}</strong></p>
        <p>Listino: {formatCurrency(nominalPrice)}/mese</p>
        <p>
          MRR effettivo: {effectiveMrr == null ? "Non disponibile" : `${formatCurrency(effectiveMrr)}/mese`}
          {company?.payment_method === "comped" ? " · Accesso gratuito" : ""}
        </p>
        {segnali.map(({ testo, rosso }) => <p key={testo} className={rosso ? "font-medium text-destructive" : "font-medium text-emerald-700 dark:text-emerald-400"}>{testo}</p>)}
      </CardContent>
    </Card>
  );
}

function HealthHistoryChart({ history }: { history: HealthSnapshot[] }) {
  if (history.length === 0) {
    return <Card><StatoVuoto icona={Activity} titolo="Nessuno storico ancora" testo="Elena CS popola questo grafico ogni giorno (cron 06:00 UTC)" /></Card>;
  }

  const max = Math.max(...history.map((h) => h.health_score), 100);
  const giorno = (h: HealthSnapshot) => new Date(h.snapshot_date).toLocaleDateString("it-IT");
  return (
    <Riquadro titolo={`Health Score · ultimi ${history.length} snapshot`}>
      <CardContent className="p-3">
        <div className="flex h-24 items-end gap-1">
          {history.map((h) => (
            <div key={h.snapshot_date} className="flex h-full flex-1 items-end" title={`${h.snapshot_date}: ${h.health_score} (${h.health_label})`}>
              <div
                className={cn("w-full rounded-t", h.health_score >= 80 ? "bg-emerald-500" : h.health_score >= 50 ? "bg-orange-500" : "bg-red-500")}
                style={{ height: `${(h.health_score / max) * 100}%`, minHeight: 4 }}
              />
            </div>
          ))}
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted-foreground"><span>{giorno(history[0])}</span><span>{giorno(history[history.length - 1])}</span></div>
      </CardContent>
    </Riquadro>
  );
}

function QuickActions({ profile, onTrigger, pending }: {
  profile: CustomerProfile;
  onTrigger: (key: WorkflowKey) => void;
  pending: boolean;
}) {
  const azioni: { key: WorkflowKey; nome: string; icona: typeof Send; ferma?: boolean }[] = [
    { key: "onboarding.day_7_first_value", nome: "Sofia: email first-value", icona: Send, ferma: !["kickoff", "first_login", "first_value"].includes(profile.onboarding_phase ?? "") },
    { key: "cs.daily_health_scoring", nome: "Elena: aggiorna analisi AI", icona: Activity },
    { key: "insight.upsell_signal", nome: "Tommaso: upsell analysis", icona: Zap, ferma: !profile.is_upsell_candidate },
    { key: "sales.proposal_generator", nome: "Marco: genera proposta", icona: Brain },
  ];
  return (
    <Riquadro titolo="Trigger manuale workflow" nota="Forza l'esecuzione di un agent su questo cliente">
      <CardContent className="flex flex-wrap gap-2 p-3">
        {azioni.map(({ key, nome, icona: Icona, ferma }) => (
          <Button key={key} variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => onTrigger(key)} disabled={pending || ferma}><Icona />{nome}</Button>
        ))}
      </CardContent>
    </Riquadro>
  );
}

const fa = (data: string) => formatDistanceToNow(new Date(data), { addSuffix: true, locale: it });

function RecentInteractions({ interactions }: {
  interactions: Array<{
    id: string;
    channel: string;
    direction: string;
    subject: string | null;
    body_preview: string | null;
    sentiment: string | null;
    ai_persona_key: string | null;
    occurred_at: string;
  }>;
}) {
  if (interactions.length === 0) return <Card><StatoVuoto icona={Mail} titolo="Nessuna interazione registrata" /></Card>;
  const umore = (s: string | null) => s && s !== "unknown" && (
    <span className={cn(s === "angry" ? "text-destructive" : s === "frustrated" ? "text-orange-700 dark:text-orange-300" : s === "positive" && "text-emerald-700 dark:text-emerald-400")}>{s}</span>
  );
  return (
    <Card className="overflow-hidden">
      <TabellaScheda righe={interactions} chiave={(r) => r.id}
        colonne={[
          { nome: "Quando", cella: (r) => fa(r.occurred_at) },
          { nome: "Canale", cella: (r) => r.channel },
          { nome: "Oggetto", cella: (r) => r.subject || "—", classe: "max-w-56 truncate font-medium", title: (r) => r.subject ?? undefined },
          { nome: "Testo", cella: (r) => r.body_preview || "—", classe: "max-w-md truncate text-muted-foreground max-lg:max-w-48", title: (r) => r.body_preview ?? undefined },
          { nome: "Umore", cella: (r) => umore(r.sentiment) || "—" },
          { nome: "Via", cella: (r) => r.ai_persona_key || "—" },
        ]}
        telefono={(r) => <>
          <p className="flex justify-between gap-2"><span className="truncate font-medium">{r.subject || r.channel}</span><span className="shrink-0 text-xs text-muted-foreground">{fa(r.occurred_at)}</span></p>
          {r.body_preview && <p className="line-clamp-2 text-muted-foreground">{r.body_preview}</p>}
          <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">{r.channel}{umore(r.sentiment)}{r.ai_persona_key && <span>via {r.ai_persona_key}</span>}</p>
        </>} />
    </Card>
  );
}

function RecentEvents({ events }: {
  events: Array<{
    event_name: string;
    category: string;
    occurred_at: string;
    properties: Record<string, unknown>;
  }>;
}) {
  const byCategory = useMemo(() => {
    const m = new Map<string, typeof events>();
    for (const e of events) m.set(e.category, [...(m.get(e.category) ?? []), e]);
    return Array.from(m.entries());
  }, [events]);

  if (events.length === 0) {
    return <Card><StatoVuoto icona={Zap} titolo="Nessun evento tracciato" testo="Tommaso popolerà ogni giorno (cron 07:00 UTC)" /></Card>;
  }

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {byCategory.map(([cat, evts]) => (
        <Riquadro key={cat} titolo={<span className="capitalize">{cat}</span>} nota={evts.length}>
          <ul className="divide-y text-sm">
            {evts.slice(0, 5).map((e, i) => (
              <li key={i} className="flex justify-between gap-2 px-3 py-1.5">
                <span className="truncate font-mono text-xs" title={e.event_name}>{e.event_name}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{formatDistanceToNow(new Date(e.occurred_at), { addSuffix: false, locale: it })}</span>
              </li>
            ))}
          </ul>
        </Riquadro>
      ))}
    </div>
  );
}

function WorkflowRunsList({ runs }: { runs: WorkflowRun[] }) {
  if (runs.length === 0) {
    return <Card><StatoVuoto icona={Brain} titolo="Nessun workflow run su questo cliente" testo="I primi workflow scattano automaticamente via cron o eventi" /></Card>;
  }
  const avvio = (r: WorkflowRun) => format(new Date(r.started_at), "dd MMM HH:mm", { locale: it });
  const costo = (r: WorkflowRun) => (r.cost_usd === null ? "—" : `$${Number(r.cost_usd).toFixed(4)}`);
  const stato = (r: WorkflowRun) => <span className={cn(r.status === "completed" ? "text-emerald-700 dark:text-emerald-400" : r.status === "failed" && "text-destructive")}>{r.status}</span>;
  return (
    <Card className="overflow-hidden">
      <TabellaScheda righe={runs} chiave={(r) => r.id}
        colonne={[
          { nome: "Workflow", cella: (r) => r.workflow_key, classe: "font-mono text-xs" },
          { nome: "Stato", cella: stato },
          { nome: "Avviato", cella: avvio },
          { nome: "Costo", cella: costo, destra: true },
          { nome: "Errore", cella: (r) => r.error_message || "—", classe: "max-w-md truncate text-destructive max-lg:max-w-40", title: (r) => r.error_message ?? undefined },
        ]}
        telefono={(r) => <>
          <p className="truncate font-mono text-xs">{r.workflow_key}</p>
          <p className="text-xs text-muted-foreground">{stato(r)} · {avvio(r)}{r.cost_usd !== null && ` · ${costo(r)}`}</p>
          {r.error_message && <p className="text-xs text-destructive">{r.error_message}</p>}
        </>} />
    </Card>
  );
}
