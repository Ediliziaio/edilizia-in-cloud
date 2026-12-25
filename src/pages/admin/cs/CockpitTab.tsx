import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { assessment } from "@/lib/customer-os/csQuality";
import { cockpitPortfolio, type CockpitProfile } from "@/lib/customer-os/cockpitPortfolio";
import type { AdminRevenueCompanyLike } from "@/lib/adminRevenue";
import { useMemo, type ReactNode } from "react";
import { PianificaRichiamo } from "@/components/admin/company/PianificaRichiamo";
import { formatEuro } from "@/lib/formatEuro";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Riquadro, Stato, Valori } from "@/components/admin/ai-shared/Pezzi";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AlertTriangle, CheckCircle2, Clock, Sparkles, TrendingUp } from "lucide-react";
import { useCustomerProfiles, type CustomerProfile } from "@/lib/customer-os/customerProfile";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
  read_at: string | null;
}

interface WorkflowStat {
  workflow_key: string;
  run_date: string;
  total_runs: number;
  completed: number;
  failed: number;
  awaiting: number;
  total_cost_usd: number | null;
}

// Data LOCALE in formato YYYY-MM-DD (convenzione repo: mai toISOString().slice
// per le date — sposta il giorno vicino a mezzanotte col fuso Europe/Rome).
const localDay = (d: Date) => d.toLocaleDateString("en-CA");
const fmtUsd = new Intl.NumberFormat("it-IT", { style: "currency", currency: "USD" });

export function CockpitTab() {
  const { permissions } = useSuperAdminPermissions();
  // ─── 0) KPI portafoglio: una sola lettura minimale della view (poche
  // centinaia di clienti) → conteggi ESATTI + somme MRR. Le card sotto usano
  // questi totali, non la lunghezza delle liste troncate dal limit.
  const { data: portfolio, isError: portfolioError } = useQuery({
    queryKey: ["cockpit-portfolio-kpi", "paying-v2"],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sp = supabase as any;
      const [profiles, companies] = await Promise.all([
        sp.from("customer_profile")
          .select("company_id,is_at_risk,is_upsell_candidate,health_label_latest,health_score_latest,health_snapshot_date,login_count_30d,features_used_30d_count,stripe_subscription_status,angry_msgs_30d,plan_name,name")
          .limit(5000),
        supabase.from("companies")
          .select("id,status,payment_method,stripe_customer_id,stripe_subscription_status,is_platform_admin_company,subscription_plans:subscription_plan_id(price_monthly,price_yearly),company_subscriptions(status,stripe_subscription_id,billing_period)")
          .eq("is_platform_admin_company", false),
      ]);
      if (profiles.error) throw profiles.error;
      if (companies.error) throw companies.error;
      const active = new Set((companies.data ?? []).filter(c => !isDemoCompanyId(c.id) && ["active","trial"].includes(c.status)).map(c => c.id));
      const eligible = ((profiles.data ?? []) as CustomerProfile[]).filter(p => active.has(p.company_id));
      const flagged = eligible.filter(p => assessment(p).reason)
        .sort((a,b) => (assessment(a).score ?? -1) - (assessment(b).score ?? -1));
      const missing = active.size - eligible.filter(p => assessment(p).measured).length;
      const safe = ((profiles.data ?? []) as CustomerProfile[]).map(p => ({
        ...p, is_at_risk: active.has(p.company_id) && !!assessment(p).reason,
      }));
      return { ...cockpitPortfolio(safe as CockpitProfile[], (companies.data ?? []) as AdminRevenueCompanyLike[]), flagged, missing };
    },
    staleTime: 5 * 60_000,
  });

  // ─── 1) Latest daily brief Beatrice ─────────────────────────────────
  const briefQuery = useQuery({
    queryKey: ["cockpit-latest-brief"],
    queryFn: async (): Promise<NotificationRow | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sp = supabase as any;
      const { data, error } = await sp
        .from("notifications")
        .select("*")
        .eq("type", "daily_brief")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data as NotificationRow | null;
    },
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  });

  // ─── 2) At-risk customers ───────────────────────────────────────────
  // ─── 3) Upsell candidates ────────────────────────────────────────────
  const upsell = useCustomerProfiles({
    upsellCandidate: true,
    limit: 5,
  });

  // ─── 4) Onboarding stalled ──────────────────────────────────────────
  const stalled = useCustomerProfiles({
    onboardingPhase: "stalled",
    limit: 5,
  });

  // ─── 5) Action queue pending ────────────────────────────────────────
  const approvals = useQuery({
    queryKey: ["cockpit-pending-actions"],
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sp = supabase as any;
      const { data, error } = await sp
        .from("silvio_pending_approvals")
        .select("id, preview_md")
        .eq("status", "awaiting")
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .limit(10);
      if (error) throw error;
      return (data ?? []) as Array<{ id: string; preview_md: string | null }>;
    },
    refetchInterval: 30_000,
    staleTime: 15_000,
    enabled: permissions.super_admin,
  });

  // ─── 6) Recent workflow runs (system health) ────────────────────────
  const workflowQuery = useQuery({
    queryKey: ["cockpit-workflow-stats"],
    queryFn: async (): Promise<WorkflowStat[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sp = supabase as any;
      const { data, error } = await sp
        .from("customer_workflow_daily_stats")
        .select("*")
        .gte("run_date", localDay(new Date(Date.now() - 7 * 86_400_000)))
        .order("run_date", { ascending: false });
      if (error) throw error;
      return (data ?? []) as WorkflowStat[];
    },
    staleTime: 5 * 60_000,
    enabled: permissions.super_admin,
  });

  const atRiskCustomers = portfolio?.flagged.slice(0, 5) ?? [];
  const upsellCandidates = upsell.data ?? [];
  const stalledOnboarding = stalled.data ?? [];
  const pendingActions = approvals.data ?? [];
  const workflowStats = workflowQuery.data;
  const todayStats = useMemo(() => {
    const today = localDay(new Date());
    return (workflowStats ?? []).filter((s) => s.run_date === today);
  }, [workflowStats]);

  const totalCostToday = useMemo(
    () => todayStats.reduce((sum, s) => sum + (Number(s.total_cost_usd) || 0), 0),
    [todayStats],
  );

  const totalRunsToday = useMemo(
    () => todayStats.reduce((sum, s) => sum + s.total_runs, 0),
    [todayStats],
  );

  const totalFailedToday = useMemo(
    () => todayStats.reduce((sum, s) => sum + s.failed, 0),
    [todayStats],
  );

  const fmtEur = (n: number) => formatEuro(Math.round(n));
  const nome = (customer: CustomerProfile) => permissions.super_admin
    ? <Link to={`/admin/aziende/${customer.company_id}`} className="hover:underline">{customer.name}</Link>
    : customer.name;
  const attivitaAI = { inAttesa: workflowQuery.isLoading, to: "/admin/ai?section=monitor" };

  return (
    <>
      <NumeriPagina titolo="Portafoglio" errore={portfolioError} inAttesa={!portfolio && !portfolioError} numeri={[
        { nome: "Clienti", valore: portfolio?.total ?? "—" },
        { nome: "Ricavi mensili", valore: portfolio ? fmtEur(portfolio.mrrTotal) : "—", spiega: "Ricavi ricorrenti mensili" },
        { nome: "Segnalati", valore: !portfolio || portfolio.missing ? "—" : portfolio.atRisk, spiega: portfolio?.missing ? "Mancano dati recenti di alcune aziende" : "Clienti segnalati", tono: portfolio?.missing ? "neutro" : "attenzione" },
        { nome: "Ricavi a rischio", valore: !portfolio || portfolio.missing ? "—" : fmtEur(portfolio.mrrAtRisk), spiega: portfolio?.missing ? "Mancano dati recenti di alcune aziende" : "Ricavi mensili dei clienti segnalati", tono: portfolio?.missing ? "neutro" : "attenzione" },
        { nome: "Coinvolti", valore: portfolio && !portfolio.missing && portfolio.scored ? portfolio.champions + "/" + portfolio.scored : "—", spiega: "Clienti che usano molto il programma" },
        ...(permissions.super_admin ? [
          { nome: "Lavori AI oggi", valore: workflowQuery.isError ? "—" : attivitaAI.inAttesa ? "…" : totalRunsToday, spiega: workflowQuery.isError ? "Attività AI non disponibile" : "Apri monitor AI", to: attivitaAI.to },
          { nome: "Errori AI", valore: workflowQuery.isError ? "—" : attivitaAI.inAttesa ? "…" : totalFailedToday, spiega: "Oggi · Apri monitor AI", tono: "attenzione" as const, to: attivitaAI.to },
          { nome: "Costo AI", valore: workflowQuery.isError ? "—" : attivitaAI.inAttesa ? "…" : fmtUsd.format(totalCostToday), spiega: "Oggi · Apri monitor AI", to: attivitaAI.to },
        ] : []),
      ]} />

      <div className="grid items-start gap-3 xl:grid-cols-2">
        <Riquadro pieno icona={AlertTriangle} titolo="Clienti a rischio"
          nota={portfolio?.missing ? `${portfolio.missing} aziende con dati insufficienti. Punteggio sospeso finché mancano dati recenti di utilizzo.` : "Controlla l’attività dell’azienda prima di ricontattarla."}
          azioni={(portfolio?.flagged.length ?? 0) > atRiskCustomers.length && <>
            <span className="text-xs text-muted-foreground">Mostrati {atRiskCustomers.length} di {portfolio?.flagged.length} clienti segnalati</span>
            {permissions.impersonation && <Link to="/admin/cs?tab=dashboard" className="text-xs font-medium text-orange-700 hover:underline dark:text-orange-300">Apri indicatori</Link>}
          </>}>
          {!portfolio && !portfolioError ? <Skeleton className="m-3 h-20" /> : portfolioError ? <Nota errore>Segnalazioni di rischio non disponibili.</Nota>
            : atRiskCustomers.length ? (
              <ElencoTabella nome="Clienti a rischio" righe={atRiskCustomers} chiave={(c) => c.company_id} comandi={(c) => <PianificaRichiamo azienda={c.company_id} nome={c.name} motivo={assessment(c).reason} />} colonne={[
                { titolo: "Azienda", cella: nome, classe: "max-w-56 truncate", suggerimento: (c) => c.name },
                { titolo: "Motivo", cella: (c) => assessment(c).reason, telefono: "intera" },
                { titolo: "Punteggio", numero: true, cella: (c) => assessment(c).score ?? "—" },
                { titolo: "Piano", cella: (c) => c.plan_name ?? "Non indicato" },
                { titolo: "Stato", telefono: "destra", cella: (c) => c.health_label_latest === "churned" ? <Stato tono="critico">Cliente perso</Stato> : <Stato tono="attenzione">Da seguire</Stato> },
              ]} />
            ) : <Nota>{portfolio?.missing ? "Nessun altro segnale verificabile." : "Nessun cliente segnalato."}</Nota>}
        </Riquadro>

        <Riquadro pieno icona={Clock} titolo="Avviamenti da seguire" nota="Aziende che hanno bisogno di aiuto per iniziare.">
          {stalled.isLoading ? <Skeleton className="m-3 h-14" /> : stalled.isError ? <Nota errore>Avviamenti non disponibili.</Nota>
            : stalledOnboarding.length ? (
              <ElencoTabella nome="Avviamenti da seguire" righe={stalledOnboarding} chiave={(c) => c.company_id} comandi={(c) => <PianificaRichiamo azienda={c.company_id} nome={c.name} motivo="Avvio fermo" />} colonne={[
                { titolo: "Azienda", cella: nome, classe: "max-w-56 truncate", suggerimento: (c) => c.name },
                { titolo: "Iscritta da", numero: true, cella: (c) => `${c.days_since_signup} ${c.days_since_signup === 1 ? "giorno" : "giorni"}` },
                { titolo: "Accessi in 30 giorni", numero: true, cella: (c) => c.login_count_30d },
              ]} />
            ) : <Nota>Nessuna segnalazione automatica. <Link className="underline" to="/admin/cs?tab=onboarding">Verifica i passaggi in Avvio clienti</Link></Nota>}
        </Riquadro>

        {permissions.super_admin && (
          <Riquadro pieno icona={CheckCircle2} titolo="Azioni da approvare" nota="Apri le proposte per verificarne il contenuto prima di approvarle."
            azioni={<Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} asChild><Link to="/admin/ai?tab=approvals">Apri approvazioni</Link></Button>}>
            {approvals.isLoading ? <Skeleton className="m-3 h-14" /> : approvals.isError ? <Nota errore>Approvazioni non disponibili.</Nota>
              : pendingActions.length ? (
                <ul className="divide-y">
                  {pendingActions.slice(0, 4).map((action) => (
                    <li key={action.id}><Link to="/admin/ai?tab=approvals" className="block truncate px-3 py-2.5 text-sm hover:bg-muted/50 sm:px-4">{action.preview_md?.trim() || "Proposta da verificare"}</Link></li>
                  ))}
                </ul>
              ) : <Nota>Nessuna azione in attesa.</Nota>}
          </Riquadro>
        )}

        <Riquadro pieno icona={TrendingUp} titolo="Possibili passaggi di piano">
          {upsell.isLoading ? <Skeleton className="m-3 h-14" /> : upsell.isError ? <Nota errore>Suggerimenti sui piani non disponibili.</Nota>
            : upsellCandidates.length ? (
              <ElencoTabella nome="Possibili passaggi di piano" righe={upsellCandidates} chiave={(c) => c.company_id} comandi={(c) => <PianificaRichiamo azienda={c.company_id} nome={c.name} motivo="Proporre un piano più grande" />} colonne={[
                { titolo: "Azienda", cella: nome, classe: "max-w-56 truncate", suggerimento: (c) => c.name },
                { titolo: "Piano", cella: (c) => c.plan_name ?? "—" },
                { titolo: "Accessi in 30 giorni", numero: true, cella: (c) => c.login_count_30d },
              ]} />
            ) : <Nota>Nessuna azienda da valutare al momento.</Nota>}
        </Riquadro>
      </div>

      <Riquadro icona={Sparkles} titolo="Riepilogo del giorno" azioni={<BottoneAggiorna onClick={() => void briefQuery.refetch()} inCorso={briefQuery.isFetching} />}>
        {briefQuery.isLoading ? <Skeleton className="h-14" /> : briefQuery.isError ? (
          <p role="alert" className="text-xs text-muted-foreground">Impossibile caricare il riepilogo.</p>
        ) : briefQuery.data ? (
          <BriefDisplay brief={briefQuery.data} />
        ) : <p className="text-xs text-muted-foreground">Riepilogo del giorno non ancora disponibile.</p>}
      </Riquadro>
    </>
  );
}

/** La riga di un riquadro vuoto o non letto. */
function Nota({ errore, children }: { errore?: boolean; children: ReactNode }) {
  return <p role={errore ? "alert" : undefined} className="px-3 py-3 text-xs text-muted-foreground sm:px-4">{children}</p>;
}

// ─── Sub-components ─────────────────────────────────────────────────────

function BriefDisplay({ brief }: { brief: NotificationRow }) {
  // body è JSON.stringify dell'ai_brief
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(brief.body);
  } catch {
    // body non parsabile, mostralo grezzo
  }

  const generatedAt = formatDistanceToNow(new Date(brief.created_at), { addSuffix: true, locale: it });

  if (!parsed) {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted-foreground">{generatedAt}</p>
        <pre className="whitespace-pre-wrap rounded-md bg-muted/50 p-3 text-xs">{brief.body}</pre>
      </div>
    );
  }

  const mrr = parsed.mrr_status as Record<string, unknown> | undefined;
  const anomalies = (parsed.anomalies as Array<Record<string, unknown>>) ?? [];
  const actions = (parsed.actions_for_florin as string[]) ?? [];

  const segno = (n: number) => (n >= 0 ? "+" : "");
  const tono = (n: number) => (n >= 0 ? "buono" as const : "critico" as const);
  const gravita: Record<string, string> = { high: "Alta", medium: "Media", low: "Bassa" };

  return (
    <div className="space-y-3">
      <p className="text-sm"><span className="font-semibold">{parsed.headline as string}</span> <span className="text-xs text-muted-foreground">{generatedAt}</span></p>

      {mrr && <Valori voci={[
        { nome: "Ricavi mensili", valore: formatEuro(Number(mrr.current)) },
        { nome: "In 24 ore", valore: `${segno(Number(mrr.delta_24h_eur))}${formatEuro(Number(mrr.delta_24h_eur))}`, tono: tono(Number(mrr.delta_24h_eur)) },
        { nome: "In 7 giorni", valore: `${segno(Number(mrr.delta_7d_pct))}${Number(mrr.delta_7d_pct).toFixed(1).replace(".", ",")}%`, tono: tono(Number(mrr.delta_7d_pct)) },
      ]} />}

      <div className="grid items-start gap-3 lg:grid-cols-2">
        {anomalies.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">Anomalie</p>
            <ul className="space-y-1 text-sm">
              {anomalies.map((a, idx) => (
                <li key={idx} className="flex items-baseline gap-2">
                  <Stato className="w-10 shrink-0" tono={a.concern_level === "high" ? "critico" : a.concern_level === "medium" ? "attenzione" : "spento"}>{gravita[a.concern_level as string] ?? (a.concern_level as string)}</Stato>
                  <span className="min-w-0"><strong className="font-medium">{a.metric as string}</strong>: {a.value as string}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {actions.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-medium text-muted-foreground">Azioni per te</p>
            <ul className="list-disc space-y-1 pl-4 text-sm marker:text-orange-500">
              {actions.map((act, idx) => <li key={idx}>{act}</li>)}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
