/**
 * AdminMarketingCommercialDashboard — la "vera" Dashboard commerciale B2B del CRM.
 *
 * Distinta da Outreach (/admin/marketing): qui la lettura è commerciale —
 * pipeline, scoring/temperatura, conversioni, team, revenue, segmentazione
 * (mestiere/zona/azienda/decision maker) e alert. Dati live dal CRM marketing
 * admin (PLATFORM_ADMIN_COMPANY_ID), nessuna migrazione: aggregazioni
 * client-side con cap, sullo stesso pattern di OutreachPipelineAnalytics.
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { SENZA_LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";
import { supabase } from "@/integrations/supabase/client";
import { useAdminMarketing } from "@/hooks/useAdminMarketing";
import { Button } from "@/components/ui/button";
import { Layers, Trophy, BarChart3, Crosshair, Package, Share2, MapPin } from "lucide-react";
import { TabsContent } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { NumeriPagina, type NumeroPagina } from "@/components/admin/NumeriPagina";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { Avviso, Barrette, Riquadro } from "@/components/admin/crm-dashboard/Riquadro";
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

type PeriodKey = "7" | "30" | "90" | "365";
const PERIODS: { id: PeriodKey; nome: string }[] = [
  { id: "7", nome: "7 giorni" },
  { id: "30", nome: "30 giorni" },
  { id: "90", nome: "90 giorni" },
  { id: "365", nome: "12 mesi" },
];

const SCHEDE = [
  { id: "overview", icon: BarChart3, label: "Panoramica" },
  { id: "pipeline", icon: Crosshair, label: "Pipeline" },
  { id: "cluster", icon: Package, label: "Segmenti e prodotti" },
  { id: "partner", icon: Share2, label: "Partner" },
  { id: "team", icon: Trophy, label: "Team" },
  { id: "mappa", icon: MapPin, label: "Mappa" },
];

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
  const periodo = PERIODS.find((p) => p.id === params.get("periodo"));
  const period: PeriodKey = periodo?.id ?? "30";
  const scheda = SCHEDE.some((s) => s.id === params.get("scheda")) ? params.get("scheda")! : "overview";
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
    return {
      rows,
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

  const conVariazione = (d: number | undefined) =>
    d != null && Number.isFinite(d) && Math.abs(d) >= 0.5 ? { testo: `${d >= 0 ? "+" : ""}${Math.round(d)}%`, su: d >= 0 } : undefined;
  const numeri: NumeroPagina[] = [
    { nome: "Trattative aperte", valore: kpis.aperte.toLocaleString("it-IT"), dettaglio: kpis.conValore ? `${eurCompact(kpis.pipelineOpenValue)} in gioco` : "nessun valore inserito" },
    ...(kpis.conValore > 0
      ? [{ nome: "Incasso atteso", valore: eurCompact(kpis.forecast), spiega: "Valore × probabilità", dettaglio: kpis.conValore < kpis.aperte ? `${kpis.aperte - kpis.conValore} senza valore` : undefined }]
      : []),
    { nome: "Azioni scadute", valore: kpis.azioniScadute, tono: kpis.azioniScadute ? "attenzione" : undefined, dettaglio: `${kpis.senzaAzione} senza azione` },
    { nome: "Lead nuovi", valore: kpis.newLeads.toLocaleString("it-IT"), spiega: "Liste importate escluse; in percentuale, il confronto col periodo prima", variazione: conVariazione(kpis.newLeadsDelta) },
    {
      nome: "Vinte", valore: kpis.wonCount, spiega: "In percentuale, il valore vinto confrontato col periodo prima", variazione: conVariazione(kpis.wonDelta),
      dettaglio: [kpis.wonValue ? eurCompact(kpis.wonValue) : null, kpis.winRate == null ? "nessuna chiusa" : `${pct(kpis.winRate)} di ${kpis.chiuse} chiuse`].filter(Boolean).join(" · "),
    },
  ];

  return (
    <PaginaAzienda
      titolo="Dashboard CRM"
      icona={BarChart3}
      schede={{ label: "Sezioni della dashboard", voci: SCHEDE, scelta: scheda, onCambia: (v) => imposta("scheda", v) }}
      azioni={<>
        <span className="text-xs text-muted-foreground max-lg:hidden" title={dateLabel}>Dati delle {ora}</span>
        <BottoneAggiorna onClick={aggiorna} inCorso={inAggiornamento} />
      </>}
    >
      {/* `key`: dopo «Aggiorna» le card rimontano e ripartono dal nuovo «adesso». */}
      <TabsContent key={nowMs} value={scheda} className="mt-0 space-y-3">
        <NumeriPagina numeri={numeri} inAttesa={isLoading}
          destra={<VisteElenco label="Periodo" valore={period} onCambia={(v) => imposta("periodo", v)} viste={PERIODS} />} />
        {isError && (
          <Avviso ruolo="alert" azione={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={aggiorna}>Riprova</Button>}>
            Non riesco a leggere tutti i dati del CRM: i numeri qui sopra sono incompleti.
          </Avviso>
        )}

        {scheda === "overview" && (
          <>
            <CrmAiInsightsBanner metrics={aiMetrics} />
            {/* Due colonne indipendenti: una card alta non lascia un buco sotto quella accanto. */}
            <div className="grid items-start gap-3 xl:grid-cols-2">
              <div className="grid min-w-0 gap-3">
                <CrmOperationalFunnel companyId={companyId} />
                <CrmUnitEconomics companyId={companyId} days={days} />
                <CrmChannelRoi companyId={companyId} days={days} />
              </div>
              <div className="grid min-w-0 gap-3">
                <CrmChannelResultsCard companyId={companyId} days={days} />
                <CampaignCostsCard companyId={companyId} />
                <CrmTrendCard companyId={companyId} days={days} />
              </div>
            </div>
            <CrmSpeedToLead companyId={companyId} days={days} />
            <CrmHotTable companyId={companyId} />
            <div className="grid items-start gap-3 lg:grid-cols-2">
              <Riquadro titolo="Pipeline per stadio" icona={Layers} inAttesa={isLoading}
                nota={`oggi · ${pipelineByStage.total} opportunità aperte${pipelineByStage.opzioni.length > 1 ? ` in ${pipelineByStage.selName}` : ""}`}
                vuoto={pipelineByStage.rows.length === 0 && "Nessuno stadio configurato o nessuna opportunità aperta."}
                destra={pipelineByStage.opzioni.length > 1 && (
                  <Select value={pipelineByStage.selId ?? undefined} onValueChange={setPipelineScelta}>
                    <SelectTrigger className="h-8 w-auto max-w-full gap-1 text-xs" aria-label="Pipeline"><SelectValue /></SelectTrigger>
                    <SelectContent>{pipelineByStage.opzioni.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} · {p.aperte}</SelectItem>)}</SelectContent>
                  </Select>
                )}>
                <Barrette righe={pipelineByStage.rows.map((r) => ({ nome: r.name, valore: r.count, testo: `${r.count}${r.value > 0 ? ` · ${eurCompact(r.value)}` : ""}` }))} />
              </Riquadro>
              <div className="grid min-w-0 gap-3">
                <CrmAlertsCard companyId={companyId} />
                <CrmNetworksStrip />
                <CrmAccountsCard companyId={companyId} />
              </div>
            </div>
          </>
        )}

        {scheda === "pipeline" && (
          <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <CrmVelocityCard companyId={companyId} />
            <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-1">
              <CrmFunnelCard companyId={companyId} days={days} />
              <CrmWinLossCard companyId={companyId} days={days} />
            </div>
          </div>
        )}

        {scheda === "cluster" && (
          <>
            <CrmProductCards companyId={companyId} />
            <div className="grid items-start gap-3 lg:grid-cols-2 xl:grid-cols-3">
              <CrmChannelsCard companyId={companyId} />
              <CrmClustersCard companyId={companyId} />
              <CrmFirmographicsCard companyId={companyId} />
            </div>
          </>
        )}

        {scheda === "partner" && <CrmPartnerReferralCard />}

        {scheda === "team" && (
          <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <CrmTeamCard companyId={companyId} days={days} />
            <CrmAgentTargetsCard companyId={companyId} />
          </div>
        )}

        {scheda === "mappa" && <CrmMapTab companyId={companyId} />}
      </TabsContent>
    </PaginaAzienda>
  );
}
