/**
 * AdminMarketingCommercialDashboard — la "vera" Dashboard commerciale B2B del CRM.
 *
 * Distinta da Outreach (/admin/marketing): qui la lettura è commerciale —
 * pipeline, scoring/temperatura, conversioni, team, revenue, segmentazione
 * (mestiere/zona/azienda/decision maker) e alert. Dati live dal CRM marketing
 * admin (PLATFORM_ADMIN_COMPANY_ID), nessuna migrazione: aggregazioni
 * client-side con cap, sullo stesso pattern di OutreachPipelineAnalytics.
 *
 * Costruzione incrementale: questa è la fondazione (filtri + KPI + pipeline).
 * Le sezioni successive (torte, fonti/ROI, cluster, Aziende, team, alert, AI)
 * si agganciano allo stesso companyId + periodo.
 */
import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { SENZA_LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";
import { supabase } from "@/integrations/supabase/client";
import { useAdminMarketing } from "@/hooks/useAdminMarketing";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  TrendingUp, TrendingDown, Layers, Trophy, RefreshCw, Loader2, BarChart3, Crosshair, Package, Share2, MapPin,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CrmWinLossCard } from "@/components/admin/crm-dashboard/CrmSegmentDonuts";
import { CrmFunnelCard, CrmChannelsCard, CrmClustersCard } from "@/components/admin/crm-dashboard/CrmSegmentBars";
import { CrmAccountsCard, CrmTeamCard, CrmAlertsCard } from "@/components/admin/crm-dashboard/CrmAccountsTeamAlerts";
import { CrmAiInsightsBanner } from "@/components/admin/crm-dashboard/CrmAiInsightsBanner";
import { CrmVelocityCard } from "@/components/admin/crm-dashboard/CrmVelocityCard";
import { CrmAgentTargetsCard } from "@/components/admin/crm-dashboard/CrmAgentTargetsCard";
import { CrmFirmographicsCard } from "@/components/admin/crm-dashboard/CrmFirmographicsCard";
import { CrmProductCards } from "@/components/admin/crm-dashboard/CrmProductCards";
import { CrmHotTable } from "@/components/admin/crm-dashboard/CrmHotTable";
import { CrmPartnerReferralCard } from "@/components/admin/crm-dashboard/CrmPartnerReferralCard";
import { CrmTrendCard } from "@/components/admin/crm-dashboard/CrmTrendCard";
import { CrmOperationalFunnel } from "@/components/admin/crm-dashboard/CrmOperationalFunnel";
import { CrmNetworksStrip } from "@/components/admin/crm-dashboard/CrmNetworksStrip";
import { CrmUnitEconomics } from "@/components/admin/crm-dashboard/CrmUnitEconomics";
import { CrmChannelRoi } from "@/components/admin/crm-dashboard/CrmChannelRoi";
import { CampaignCostsCard } from "@/components/admin/crm-dashboard/CampaignCostsCard";
import { CrmSpeedToLead } from "@/components/admin/crm-dashboard/CrmSpeedToLead";
import { CrmMapTab } from "@/components/admin/crm-dashboard/CrmMapTab";
import { CrmChannelResultsCard } from "@/components/admin/crm-dashboard/CrmChannelResultsCard";
import { motion } from "framer-motion";

type PeriodKey = "7" | "30" | "90" | "365";
const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "7", label: "7 giorni" },
  { key: "30", label: "30 giorni" },
  { key: "90", label: "90 giorni" },
  { key: "365", label: "12 mesi" },
];

const SCHEDE = [
  { v: "overview", icon: BarChart3, label: "Panoramica" },
  { v: "pipeline", icon: Crosshair, label: "Pipeline" },
  { v: "cluster", icon: Package, label: "Segmenti e prodotti" },
  { v: "partner", icon: Share2, label: "Partner" },
  { v: "team", icon: Trophy, label: "Team" },
  { v: "mappa", icon: MapPin, label: "Mappa" },
];

/** Reveal-on-scroll leggero per le sezioni della dashboard (una volta sola). */
function Reveal({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ duration: 0.35, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

const eur = (n: number) =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(
    Math.round(n || 0),
  );
const eurCompact = (n: number) => {
  const v = Math.round(n || 0);
  if (Math.abs(v) >= 1000) return `€ ${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k`;
  return eur(v);
};
const pct = (n: number) => `${Math.round(n || 0)}%`;

interface OppRow {
  status: string | null;
  value: number | null;
  probability: number | null;
  created_at: string | null;
  won_at: string | null;
  lost_at: string | null;
  stage_id: string | null;
  pipeline_id: string | null;
  next_action_date: string | null;
}
interface StageRow {
  id: string;
  name: string | null;
  position: number | null;
  pipeline_id: string | null;
}
interface PipelineRow {
  id: string;
  name: string | null;
  position: number | null;
}
/** Probabilità vuota = 50%, come il «Ponderato» della pagina Opportunità
 *  (OpportunityStatsStrip): prima qui valeva 0 e il forecast era più basso. */
const normProb = (p: number | null) => {
  if (p == null) return 0.5;
  return p > 1 ? p / 100 : p; // accetta sia 0-100 sia 0-1
};

export default function AdminMarketingCommercialDashboard() {
  const { companyId } = useAdminMarketing();
  const qc = useQueryClient();
  // Periodo e scheda nell'indirizzo: tornando indietro da un contatto si ritrova la stessa vista.
  const [params, setParams] = useSearchParams();
  const periodo = PERIODS.find((p) => p.key === params.get("periodo"));
  const period: PeriodKey = periodo?.key ?? "30";
  const scheda = SCHEDE.some((s) => s.v === params.get("scheda")) ? params.get("scheda")! : "overview";
  const imposta = (chiave: string, valore: string) =>
    setParams((p) => { const n = new URLSearchParams(p); n.set(chiave, valore); return n; }, { replace: true });
  // Pipeline mostrata in «Pipeline per stadio» (null = quella con più aperte).
  const [pipelineScelta, setPipelineScelta] = useState<string | null>(null);
  // "Adesso" catturato una volta a mount: Date.now() è impuro e non può stare
  // dentro useMemo (regola purity del React Compiler).
  const [nowMs, setNowMs] = useState(() => Date.now());
  const aggiorna = () => {
    setNowMs(Date.now());
    void qc.invalidateQueries({ queryKey: ["crm-dash"] });
  };
  const days = Number(period);

  const opps = useQuery({
    queryKey: ["crm-dash", "opps", companyId],
    staleTime: 60_000,
    // A pagine: il server si ferma a mille righe e `.limit(5000)` non lo dice.
    queryFn: () =>
      leggiTutteLeRighe<OppRow>((da, a) =>
        supabase
          .from("marketing_opportunities")
          .select("status,value,probability,created_at,won_at,lost_at,stage_id,pipeline_id,next_action_date")
          .eq("company_id", companyId)
          .is("deleted_at", null)
          .order("id")
          .range(da, a),
      ),
  });

  const stages = useQuery({
    // Chiave diversa da CrmHotTable ("stages", senza pipeline_id): stessa
    // chiave con colonne diverse = chi arriva primo vince e l'altro legge male.
    queryKey: ["crm-dash", "stages-con-pipeline", companyId],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_pipeline_stages")
        .select("id,name,position,pipeline_id")
        .eq("company_id", companyId)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data ?? []) as StageRow[];
    },
  });

  const pipelines = useQuery({
    queryKey: ["crm-dash", "pipelines", companyId],
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_pipelines")
        .select("id,name,position")
        .eq("company_id", companyId)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data ?? []) as PipelineRow[];
    },
  });

  // KPI contatti via COUNT server-side. Prima si scaricavano 5.000 righe e si
  // contava in memoria: con 89.000+ contatti in rubrica era un campione
  // arbitrario del ~6% (senza ORDER BY l'ordine non e' definito) -> "Lead
  // nuovi", "Caldi senza follow-up" e sparkline completamente sballati.
  const contactStats = useQuery({
    queryKey: ["crm-dash", "contact-stats", companyId, days, nowMs],
    staleTime: 60_000,
    queryFn: async () => {
      const DAY = 86_400_000;
      const WEEK = 7 * DAY;
      const winStartIso = new Date(nowMs - days * DAY).toISOString();
      const priorStartIso = new Date(nowMs - 2 * days * DAY).toISOString();
      const base = () =>
        supabase
          .from("marketing_contacts")
          .select("id", { count: "exact", head: true })
          .eq("company_id", companyId)
          .or(SENZA_LISTE_IMPORTATE);
      // 8 settimane per la sparkline: [7 settimane fa ... settimana corrente]
      const weekRanges = Array.from({ length: 8 }, (_, i) => {
        const end = nowMs - (7 - i - 1) * WEEK;
        const start = nowMs - (7 - i) * WEEK;
        return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
      });
      const [newWin, newPrior, ...weeks] = await Promise.all([
        base().gte("created_at", winStartIso),
        base().gte("created_at", priorStartIso).lt("created_at", winStartIso),
        ...weekRanges.map((w) => base().gte("created_at", w.start).lt("created_at", w.end)),
      ]);
      // Un conteggio fallito è un errore, non uno zero.
      const cnt = (r: { count: number | null; error: unknown }) => {
        if (r.error) throw r.error;
        return r.count ?? 0;
      };
      return {
        newLeads: cnt(newWin),
        newLeadsPrior: cnt(newPrior),
        sparkLeads: weeks.map(cnt),
      };
    },
  });

  const isLoading = opps.isLoading || stages.isLoading || pipelines.isLoading || contactStats.isLoading;
  // "||", non "&&": se anche UNA sola fonte fallisce i KPI sono incompleti e
  // l'utente deve vederlo (prima serviva il fallimento di entrambe).
  const isError = opps.isError || stages.isError || pipelines.isError || contactStats.isError;

  const kpis = useMemo(() => {
    const now = nowMs;
    const winStart = now - days * 86_400_000;
    const priorStart = now - 2 * days * 86_400_000;
    const inWin = (iso: string | null) => {
      if (!iso) return false;
      const t = new Date(iso).getTime();
      return t >= winStart && t <= now;
    };
    const inPrior = (iso: string | null) => {
      if (!iso) return false;
      const t = new Date(iso).getTime();
      return t >= priorStart && t < winStart;
    };
    const o = opps.data ?? [];

    const open = o.filter((x) => (x.status ?? "open") === "open");
    const pipelineOpenValue = open.reduce((s, x) => s + (x.value ?? 0), 0);
    const conValore = open.filter((x) => (x.value ?? 0) > 0).length;
    const azioniScadute = open.filter((x) => x.next_action_date && new Date(x.next_action_date).getTime() <= now).length;
    const senzaAzione = open.filter((x) => !x.next_action_date).length;
    const forecast = open.reduce((s, x) => s + (x.value ?? 0) * normProb(x.probability), 0);

    // Vinte/perse NEL periodo = data di chiusura (won_at / lost_at), una regola
    // sola per tutta la dashboard. Prima si usava updated_at: una nota scritta
    // oggi su una vinta di marzo la contava tra le vinte del mese.
    const wonWin = o.filter((x) => x.status === "won" && inWin(x.won_at));
    const wonPrior = o.filter((x) => x.status === "won" && inPrior(x.won_at));
    const wonValue = wonWin.reduce((s, x) => s + (x.value ?? 0), 0);
    const wonValuePrior = wonPrior.reduce((s, x) => s + (x.value ?? 0), 0);

    const lostWin = o.filter((x) => x.status === "lost" && inWin(x.lost_at)).length;
    const lostPrior = o.filter((x) => x.status === "lost" && inPrior(x.lost_at)).length;
    const closedWin = wonWin.length + lostWin;
    // Senza chiusure non c'è un win rate: «0%» voleva dire «le hai perse tutte».
    const winRate = closedWin ? (wonWin.length / closedWin) * 100 : null;
    const closedPrior = wonPrior.length + lostPrior;
    const winRatePrior = closedPrior ? (wonPrior.length / closedPrior) * 100 : null;

    // Lead nuovi / caldi: COUNT esatti server-side (vedi contactStats sopra).
    const newLeads = contactStats.data?.newLeads ?? 0;
    const newLeadsPrior = contactStats.data?.newLeadsPrior ?? 0;

    const delta = (cur: number, prev: number) => (prev > 0 ? ((cur - prev) / prev) * 100 : undefined);

    // Sparkline (8 settimane) dai dati già in memoria: trend reale, zero query extra.
    const WEEK = 7 * 86_400_000;
    const weekIdx = (iso: string | null) => {
      if (!iso) return -1;
      const t = new Date(iso).getTime();
      if (Number.isNaN(t)) return -1;
      const weeksAgo = Math.floor((now - t) / WEEK);
      const i = 7 - weeksAgo;
      return i >= 0 && i <= 7 ? i : -1;
    };
    const sparkLeads = contactStats.data?.sparkLeads ?? Array.from({ length: 8 }, () => 0);
    const sparkWon = Array.from({ length: 8 }, () => 0);
    for (const x of o) {
      if (x.status !== "won") continue;
      const i = weekIdx(x.won_at);
      if (i >= 0) sparkWon[i] += x.value ?? 0;
    }

    return {
      sparkLeads,
      sparkWon,
      aperte: open.length,
      conValore,
      azioniScadute,
      senzaAzione,
      chiuse: closedWin,
      pipelineOpenValue,
      forecast,
      wonValue,
      wonCount: wonWin.length,
      wonDelta: delta(wonValue, wonValuePrior),
      winRate,
      winRateDeltaPt: winRate != null && winRatePrior != null ? winRate - winRatePrior : undefined,
      newLeads,
      newLeadsDelta: delta(newLeads, newLeadsPrior),
    };
  }, [opps.data, contactStats.data, days, nowMs]);

  // «Pipeline per stadio»: una pipeline alla volta. Prima metteva in fila i 116
  // stadi di 13 pipeline (con nomi ripetuti: «Nuovo» tredici volte).
  const pipelineByStage = useMemo(() => {
    const aperte = (opps.data ?? []).filter((x) => (x.status ?? "open") === "open");
    const pl = pipelines.data ?? [];
    const apertePerPipeline = new Map<string, number>();
    for (const x of aperte) if (x.pipeline_id) apertePerPipeline.set(x.pipeline_id, (apertePerPipeline.get(x.pipeline_id) ?? 0) + 1);
    const opzioni = pl.map((p) => ({ id: p.id, name: p.name ?? "—", aperte: apertePerPipeline.get(p.id) ?? 0 }));
    const predefinita = [...opzioni].sort((a, b) => b.aperte - a.aperte)[0]?.id ?? null;
    const selId = pipelineScelta && opzioni.some((p) => p.id === pipelineScelta) ? pipelineScelta : predefinita;

    const o = aperte.filter((x) => x.pipeline_id === selId);
    const st = (stages.data ?? []).filter((s) => s.pipeline_id === selId);
    const byStage = new Map<string, { count: number; value: number }>();
    for (const x of o) {
      if (!x.stage_id) continue;
      const cur = byStage.get(x.stage_id) ?? { count: 0, value: 0 };
      cur.count += 1;
      cur.value += x.value ?? 0;
      byStage.set(x.stage_id, cur);
    }
    const rows = st.map((s) => ({
      id: s.id,
      name: s.name ?? "—",
      count: byStage.get(s.id)?.count ?? 0,
      value: byStage.get(s.id)?.value ?? 0,
    }));
    const maxCount = Math.max(1, ...rows.map((r) => r.count));
    return {
      rows,
      maxCount,
      total: o.length,
      opzioni,
      selId,
      selName: opzioni.find((p) => p.id === selId)?.name ?? "",
    };
  }, [opps.data, stages.data, pipelines.data, pipelineScelta]);

  // Snapshot compatto da passare alla edge function crm-ai-insights.
  const aiMetrics = useMemo<Record<string, unknown>>(
    () => ({
      periodo_giorni: days,
      trattative_aperte: kpis.aperte,
      trattative_con_valore: kpis.conValore,
      trattative_senza_prossima_azione: kpis.senzaAzione,
      trattative_con_azione_scaduta: kpis.azioniScadute,
      pipeline_aperta_eur: Math.round(kpis.pipelineOpenValue),
      forecast_pesato_eur: Math.round(kpis.forecast),
      vinto_eur: Math.round(kpis.wonValue),
      vinti_n: kpis.wonCount,
      trattative_chiuse_n: kpis.chiuse,
      win_rate_pct: kpis.winRate == null ? null : Math.round(kpis.winRate),
      lead_nuovi: kpis.newLeads,
      lead_nuovi_delta_pct: kpis.newLeadsDelta == null ? null : Math.round(kpis.newLeadsDelta),
      pipeline_mostrata: pipelineByStage.selName,
      pipeline_per_stadio: pipelineByStage.rows.map((r) => ({
        stadio: r.name,
        opportunita: r.count,
        valore_eur: Math.round(r.value),
      })),
    }),
    [kpis, pipelineByStage, days],
  );

  const dateLabel = useMemo(() => {
    const s = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(nowMs));
    return s.charAt(0).toUpperCase() + s.slice(1);
  }, [nowMs]);

  const ora = new Date(nowMs).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  const inAggiornamento = opps.isFetching || contactStats.isFetching;

  return (
    <div className="space-y-3 p-1">
      {/* Testata bassa: titolo, periodo e numeri in due righe. Prima occupava un terzo dello schermo. */}
      <section className="overflow-hidden rounded-xl bg-eic-navy-deep px-4 py-3 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-0.5">
            <h1 className="text-lg font-semibold leading-tight">Dashboard CRM</h1>
            <p className="flex items-center gap-x-2 text-xs text-blue-50/80">
              <span title={dateLabel}>Dati delle {ora}</span>
              <button type="button" onClick={aggiorna} disabled={inAggiornamento} className="inline-flex items-center gap-1 font-medium text-orange-200 hover:text-white disabled:opacity-60">
                <RefreshCw className={"h-3.5 w-3.5" + (inAggiornamento ? " animate-spin" : "")} aria-hidden="true" /> Aggiorna
              </button>
            </p>
          </div>
          <div className="inline-flex shrink-0 overflow-hidden rounded-lg border border-white/15 bg-white/5 p-0.5 max-sm:w-full">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={period === p.key}
                  onClick={() => imposta("periodo", p.key)}
                  className={
                    "relative min-w-0 flex-1 whitespace-nowrap rounded-md px-2 py-1 text-[13px] transition-colors sm:px-2.5 " +
                    (period === p.key ? "font-semibold text-white" : "text-blue-50/70 hover:text-white")
                  }
                >
                  {period === p.key && (
                    <motion.span
                      layoutId="crm-period-pill"
                      className="absolute inset-0 rounded-md bg-gradient-to-r from-orange-500 to-eic-amber-strong"
                      transition={{ type: "spring", stiffness: 500, damping: 35 }}
                    />
                  )}
                  <span className="relative">{p.label}</span>
                </button>
              ))}
          </div>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-x-6 gap-y-2 border-t border-white/10 pt-2.5">
          <HeroKpi label="Trattative aperte" value={kpis.aperte.toLocaleString("it-IT")} hint={kpis.conValore ? `${eurCompact(kpis.pipelineOpenValue)} in gioco` : "nessun valore inserito"} loading={isLoading} />
          {kpis.conValore > 0 && (
            <HeroKpi label="Incasso atteso" value={eurCompact(kpis.forecast)} hint={kpis.conValore < kpis.aperte ? `${kpis.aperte - kpis.conValore} senza valore` : "valore × probabilità"} loading={isLoading} />
          )}
          <HeroKpi label="Azioni scadute" value={String(kpis.azioniScadute)} tone="warn" hint={`${kpis.senzaAzione} senza azione`} loading={isLoading} />
          <HeroKpi label="Lead nuovi" value={kpis.newLeads.toLocaleString("it-IT")} hint="liste importate escluse" delta={kpis.newLeadsDelta} loading={isLoading} />
          <HeroKpi
            label="Vinte" value={String(kpis.wonCount)} delta={kpis.wonDelta} loading={isLoading}
            hint={[kpis.wonValue ? eurCompact(kpis.wonValue) : null, kpis.winRate == null ? "nessuna chiusa" : `${pct(kpis.winRate)} di ${kpis.chiuse} chiuse`].filter(Boolean).join(" · ")}
          />
        </div>
      </section>

      {isError && (
        <Card>
          <CardContent className="p-6 text-center text-sm text-muted-foreground">
            <p role="alert">Non riesco a leggere tutti i dati del CRM: i numeri qui sopra sono incompleti.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={aggiorna}>Riprova</Button>
          </CardContent>
        </Card>
      )}

      <Tabs key={nowMs} value={scheda} onValueChange={(v) => imposta("scheda", v)} className="w-full">
        <div className="-mx-1 overflow-x-auto px-1">
          <TabsList className="inline-flex h-auto items-center gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800/60">
            {SCHEDE.map((t) => (
              <TabsTrigger
                key={t.v}
                value={t.v}
                className="gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium text-slate-500 transition-all hover:text-slate-800 data-[state=active]:bg-gradient-to-r data-[state=active]:from-orange-500 data-[state=active]:to-amber-500 data-[state=active]:text-white data-[state=active]:shadow-md data-[state=active]:shadow-orange-500/30 dark:text-slate-400 dark:hover:text-slate-100"
              >
                <t.icon className="h-4 w-4" aria-hidden="true" /> {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {/* ─── OVERVIEW ─────────────────────────────────────────────── */}
        <TabsContent value="overview" className="space-y-4 pt-2">
          <CrmAiInsightsBanner metrics={aiMetrics} />

          {/* Imbuto (da sempre) accanto ai risultati per canale (periodo). */}
          <Reveal className="grid items-start gap-4 xl:grid-cols-2">
            <CrmOperationalFunnel companyId={companyId} />
            <CrmChannelResultsCard companyId={companyId} days={days} />
          </Reveal>

          {/* Da computer due colonne: a tutta larghezza una card sola lasciava
              metà schermo vuoto. */}
          <Reveal className="grid items-start gap-4 xl:grid-cols-2">
            <CrmUnitEconomics companyId={companyId} days={days} />
            {/* Input spese: senza questa card CPL/CAC/ROAS restavano per sempre
                "aggiungi i costi" — non esisteva NESSUN posto dove inserirli. */}
            <CampaignCostsCard companyId={companyId} />
          </Reveal>

          <Reveal className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <CrmChannelRoi companyId={companyId} days={days} />
            <CrmSpeedToLead companyId={companyId} days={days} />
            <div className="lg:col-span-2 xl:col-span-1">
              <CrmTrendCard companyId={companyId} days={days} />
            </div>
          </Reveal>

          <Reveal><CrmHotTable companyId={companyId} /></Reveal>

          {/* Riga: pipeline per stadio + alert */}
          <Reveal className="grid items-start gap-4 lg:grid-cols-2">
          <Card>
            <CardContent className="p-4 sm:p-5">
              <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
                <Layers className="h-4 w-4" aria-hidden="true" /> Pipeline per stadio
                <span className="text-xs font-normal text-muted-foreground">· oggi</span>
                {pipelineByStage.opzioni.length > 1 && (
                  <Select value={pipelineByStage.selId ?? undefined} onValueChange={setPipelineScelta}>
                    <SelectTrigger className="ml-auto h-8 w-auto max-w-[55%] gap-1 text-xs font-normal" aria-label="Pipeline">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {pipelineByStage.opzioni.map((p) => (
                        <SelectItem key={p.id} value={p.id}>
                          {p.name} · {p.aperte}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
              <p className="-mt-2 mb-3 text-xs text-muted-foreground">
                {pipelineByStage.total} opportunità aperte{pipelineByStage.opzioni.length > 1 ? ` in ${pipelineByStage.selName}` : ""}
              </p>
              {isLoading ? (
                <div className="flex items-center justify-center py-10 text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                </div>
              ) : pipelineByStage.rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Nessuno stadio configurato o nessuna opportunità aperta.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5 text-[13px]">
                  {pipelineByStage.rows.map((r) => (
                    <div key={r.id}>
                      <div className="mb-1 flex justify-between">
                        <span>{r.name}</span>
                        <span className="text-muted-foreground">
                          {r.count}{r.value > 0 && ` · ${eurCompact(r.value)}`}
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded bg-muted">
                        <motion.div
                          className="h-2 rounded bg-primary"
                          initial={{ width: 0 }}
                          animate={{ width: r.count > 0 ? `${Math.max(2, (r.count / pipelineByStage.maxCount) * 100)}%` : 0 }}
                          transition={{ duration: 0.7, ease: "easeOut" }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
            <CrmAlertsCard companyId={companyId} />
          </Reveal>

          <Reveal className="grid items-start gap-4 xl:grid-cols-2">
            <CrmNetworksStrip />
            <CrmAccountsCard companyId={companyId} />
          </Reveal>
        </TabsContent>

        {/* ─── PIPELINE ─────────────────────────────────────────────── */}
        <TabsContent value="pipeline" className="space-y-4 pt-2">
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <CrmVelocityCard companyId={companyId} />
            <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-1">
              <CrmFunnelCard companyId={companyId} days={days} />
              <CrmWinLossCard companyId={companyId} days={days} />
            </div>
          </div>
        </TabsContent>

        {/* ─── CLUSTER & LTV ────────────────────────────────────────── */}
        <TabsContent value="cluster" className="space-y-4 pt-2">
          <CrmProductCards companyId={companyId} />
          <div className="grid items-start gap-4 lg:grid-cols-2 xl:grid-cols-3">
            <CrmChannelsCard companyId={companyId} />
            <CrmClustersCard companyId={companyId} />
            <CrmFirmographicsCard companyId={companyId} />
          </div>
        </TabsContent>

        {/* ─── PARTNER & REFERRAL ───────────────────────────────────── */}
        <TabsContent value="partner" className="space-y-4 pt-2">
          <CrmPartnerReferralCard />
        </TabsContent>

        {/* ─── TEAM ─────────────────────────────────────────────────── */}
        <TabsContent value="team" className="space-y-4 pt-2">
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <CrmTeamCard companyId={companyId} days={days} />
            <CrmAgentTargetsCard companyId={companyId} />
          </div>
        </TabsContent>

        {/* ─── MAPPA ────────────────────────────────────────────────── */}
        <TabsContent value="mappa" className="space-y-4 pt-2">
          <CrmMapTab companyId={companyId} />
        </TabsContent>
      </Tabs>

    </div>
  );
}

/** Un numero della testata: etichetta sopra, valore e nota sulla stessa riga. */
function HeroKpi({ label, value, delta, tone, hint, loading }: {
  label: string; value: string; delta?: number; tone?: "warn"; hint: string; loading?: boolean;
}) {
  const conDelta = typeof delta === "number" && Number.isFinite(delta) && Math.abs(delta) >= 0.5;
  const sale = (delta ?? 0) >= 0;
  const Freccia = sale ? TrendingUp : TrendingDown;
  return (
    <div className="min-w-[140px] flex-1">
      <div className="text-xs text-blue-100/80">{label}</div>
      {loading ? (
        <div className="mt-1 h-5 w-16 animate-pulse rounded bg-white/15" />
      ) : (
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className={"text-lg font-bold leading-tight tabular-nums " + (tone === "warn" && value !== "0" ? "text-amber-300" : "text-white")}>{value}</span>
          {conDelta ? (
            <span className={"inline-flex items-center gap-0.5 text-xs " + (sale ? "text-emerald-300" : "text-red-300")}>
              <Freccia className="h-3 w-3" aria-hidden="true" /> {sale && "+"}{Math.round(delta)}% sul periodo prima
            </span>
          ) : (
            <span className="text-xs text-blue-50/70">{hint}</span>
          )}
        </div>
      )}
    </div>
  );
}
