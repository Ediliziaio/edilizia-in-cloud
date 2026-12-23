import { PipelineOggi, usePipelineOggi } from "@/components/reporting/PipelineOggi";
import { useReportPeriod } from "@/components/reporting/ReportPeriod";
import { useMemo, useState } from "react";
import { useURLFilters } from "@/hooks/useURLFilters";
import { usePipelines } from "@/hooks/useOpportunitiesData";
import { useAreaNavigate } from "@/hooks/useAreaNavigate";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Users, BarChart3, TrendingUp, GitCompareArrows, Target } from "lucide-react";
import {
  useVendorKPI,
  useVendorTrend,
  useVendorFunnel,
  useVendorIntegrationHealth,
} from "@/hooks/useVendorReport";
import { startOfMonth, endOfMonth, startOfYear, endOfYear, subMonths, subYears, startOfDay, endOfDay, format, parseISO } from "date-fns";
import { aggregateTeamKPI, periodoPrecedente } from "@/lib/reporting/venditoriRegole";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { KPISection } from "./KPISection";
import { AppuntamentiScorecard } from "./AppuntamentiScorecard";
import { TempisticheScorecard } from "./TempisticheScorecard";
import { AgentRadarProfile } from "./AgentRadarProfile";
import { VendorOperationalDiagnosis } from "./VendorOperationalDiagnosis";
import { VenditoriFunnel } from "./VenditoriFunnel";
import { ObiettivoTeam } from "./ObiettivoTeam";
import { VenditoriRanking } from "./VenditoriRanking";
import { VenditoriTrend } from "./VenditoriTrend";
import { VenditoriInsights } from "./VenditoriInsights";
import { VenditoriConfronto } from "./VenditoriConfronto";
import { ReportExportMenu } from "../shared/ReportExportMenu";
import { ObiettiviVenditoriDialog } from "./ObiettiviVenditoriDialog";
import { useObiettiviVenditori } from "@/hooks/useObiettiviVenditori";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const VENDOR_PERIODS: { value: string; label: string }[] = [
  { value: "mese", label: "Questo mese" },
  { value: "mese_prec", label: "Mese scorso" },
  { value: "trimestre", label: "Ultimo trimestre" },
  { value: "semestre", label: "Ultimo semestre" },
  { value: "anno", label: "Anno corrente" },
  { value: "anno_prec", label: "Anno scorso" },
  { value: "custom", label: "Personalizzato…" },
];

// Risolve la fascia temporale scelta (scorciatoia o range custom) in un intervallo date.
function resolveVendorRange(key: string, customFrom: string, customTo: string): { inizio: Date; fine: Date } {
  const now = new Date();
  switch (key) {
    case "mese": return { inizio: startOfMonth(now), fine: endOfMonth(now) };
    case "mese_prec": { const m = subMonths(now, 1); return { inizio: startOfMonth(m), fine: endOfMonth(m) }; }
    // «Ultimo trimestre» = questo mese e i due prima (era startOf(mese − 3): 4 mesi).
    case "trimestre": return { inizio: startOfMonth(subMonths(now, 2)), fine: endOfMonth(now) };
    case "semestre": return { inizio: startOfMonth(subMonths(now, 5)), fine: endOfMonth(now) };
    case "anno": return { inizio: startOfYear(now), fine: endOfYear(now) };
    case "anno_prec": { const y = subYears(now, 1); return { inizio: startOfYear(y), fine: endOfYear(y) }; }
    case "custom": {
      // parseISO legge «2026-08-10» come giorno locale; new Date() lo leggeva in UTC
      const f = customFrom ? startOfDay(parseISO(customFrom)) : startOfMonth(subMonths(now, 2));
      const t = customTo ? endOfDay(parseISO(customTo)) : now;
      return f.getTime() <= t.getTime() ? { inizio: f, fine: t } : { inizio: t, fine: f };
    }
    default: return { inizio: startOfMonth(subMonths(now, 2)), fine: endOfMonth(now) };
  }
}

const EXPORT_COLUMNS = [
  { key: "nome_agente", label: "Agente" },
  { key: "opp_totali", label: "Opportunità create nel periodo" },
  { key: "opp_vinte", label: "Vinte" },
  { key: "opp_perse", label: "Perse" },
  { key: "opp_aperte", label: "Aperte" },
  { key: "tasso_chiusura", label: "Tasso Chiusura %" },
  { key: "tasso_conversione", label: "Tasso Conversione %" },
  { key: "fatturato_generato", label: "Fatturato €" },
  { key: "importo_medio_chiusura", label: "Importo Medio €" },
  { key: "pipeline_valore", label: "Pipeline €" },
  { key: "appuntamenti_fissati", label: "App. Fissati" },
  { key: "appuntamenti_effettuati", label: "App. Effettuati" },
  { key: "tasso_show_up", label: "Show-Up %" },
  { key: "avg_giorni_chiusura", label: "Giorni Chiusura Media" },
  { key: "nuovi_contatti", label: "Nuovi Contatti" },
];

const VISTE = ["overview", "ranking", "trend", "confronto"];

// Mesi di cui arretrare per il confronto; il periodo libero confronta i giorni subito prima.
const MESI_CONFRONTO: Record<string, number | null> = {
  mese: 1, mese_prec: 1, trimestre: 3, semestre: 6, anno: 12, anno_prec: 12, custom: null,
};

const VenditoriPerformanceReport = () => {
  const t = useT();
  // Periodo, venditore e scheda stanno nell'URL: un link mandato a un collega
  // o un ricarica della pagina mostrano gli stessi numeri.
  const { params: filtri, setParam } = useURLFilters({
    periodKey: { key: "periodo", defaultValue: "trimestre" },
    customFrom: { key: "da", defaultValue: "" },
    customTo: { key: "a", defaultValue: "" },
    agentId: { key: "venditore", defaultValue: "tutti" },
    activeTab: { key: "vista", defaultValue: "overview" },
    pipelineId: { key: "pipeline", defaultValue: "tutte" },
  });
  const periodKey = VENDOR_PERIODS.some((p) => p.value === filtri.periodKey) ? filtri.periodKey : "trimestre";
  const customFrom = /^\d{4}-\d{2}-\d{2}$/.test(filtri.customFrom) ? filtri.customFrom : "";
  const customTo = /^\d{4}-\d{2}-\d{2}$/.test(filtri.customTo) ? filtri.customTo : "";
  const agentId = filtri.agentId;
  // Telefono: due viste (Panoramica e Classifica); andamento e confronto sono grafici da computer.
  const isMobile = useIsMobile();
  const activeTab = VISTE.includes(filtri.activeTab) && !(isMobile && (filtri.activeTab === "trend" || filtri.activeTab === "confronto"))
    ? filtri.activeTab
    : "overview";
  const setPeriodKey = (v: string) => setParam("periodKey", v);
  const setCustomFrom = (v: string) => setParam("customFrom", v);
  const setCustomTo = (v: string) => setParam("customTo", v);
  const setAgentId = (v: string) => setParam("agentId", v);
  const setActiveTab = (v: string) => setParam("activeTab", v);
  const navigate = useAreaNavigate();
  // Con più pipeline (privati e aziende, fotovoltaico e serramenti…) i numeri
  // messi insieme non dicono niente: si sceglie quale guardare.
  // Quella dell'URL vale subito (niente numeri di tutte le pipeline mostrati e
  // poi rifatti); scartata se non è un id o, arrivato l'elenco, non c'è.
  const { data: pipelines = [], isSuccess: pipelineCaricate } = usePipelines();
  const pipelineId = /^[0-9a-f-]{36}$/i.test(filtri.pipelineId)
    && (!pipelineCaricate || pipelines.some((p: { id: string }) => p.id === filtri.pipelineId))
    ? filtri.pipelineId
    : undefined;
  const setPipelineId = (v: string) => setParam("pipelineId", v);

  const shared = useReportPeriod();
  const localRange = useMemo(
    () => resolveVendorRange(periodKey, customFrom, customTo),
    [periodKey, customFrom, customTo],
  );
  const { inizio, fine } = shared ?? localRange;
  const effectiveAgentId = agentId === "tutti" ? undefined : agentId;
  // Sempre la lista completa: il venditore si sceglie qui. Chiedendo alla
  // funzione un venditore solo, la tendina restava con lui solo e il radar
  // (che confronta con il team) non poteva comparire.
  const { data: rawKpiList = [], isLoading, isError: erroreKpi, refetch: riprovaKpi } = useVendorKPI(inizio, fine, undefined, true, pipelineId);
  const precedenteRange = useMemo(
    () => periodoPrecedente(inizio, fine, shared ? null : MESI_CONFRONTO[periodKey] ?? null),
    [inizio, fine, periodKey, shared],
  );
  const { data: rawKpiPrecedente = [] } = useVendorKPI(
    precedenteRange.inizio, precedenteRange.fine, undefined, activeTab === "overview", pipelineId,
  );
  const etichettaPrecedente = `${format(precedenteRange.inizio, "d MMM yyyy", { locale: dateFnsCampo() })} – ${format(precedenteRange.fine, "d MMM yyyy", { locale: dateFnsCampo() })}`;

  // Il report Venditori deve mostrare i VENDITORI: escludi chi è SOLO call center
  // (gestisce appuntamenti ma non è il venditore che chiude). Stessa definizione
  // del campo "Venditore" delle opportunità. La RPC get_vendor_kpi_per_agent
  // raggruppa per assigned_to SENZA filtrare i ruoli → filtriamo qui.
  // Fallback sicuro: se i ruoli non sono ancora disponibili, NON filtriamo
  // (meglio mostrare tutto che una lista vuota).
  const companyId = useEffectiveCompanyId();
  const { data: allStaff = [] } = useCompanyStaffUsers(companyId, "all");
  // Obiettivi del mese per venditore: li imposta un amministratore, e la
  // classifica mostra a che punto è ciascuno.
  const permessi = usePermissions();
  const [obiettiviAperti, setObiettiviAperti] = useState(false);
  const { data: obiettivi } = useObiettiviVenditori(inizio, fine);
  const pureCallCenter = useMemo(() => new Set(
    allStaff
      .filter((s) => {
        const roles = s.roles ?? [];
        return (
          roles.includes("call_center") &&
          !roles.some((r) => r === "super_admin" || r === "company_admin" || r === "salesperson")
        );
      })
      .map((s) => s.id),
  ), [allStaff]);
  const kpiList = useMemo(
    () => (pureCallCenter.size ? rawKpiList.filter((k) => !pureCallCenter.has(k.agent_id)) : rawKpiList),
    [rawKpiList, pureCallCenter],
  );
  const aperte = usePipelineOggi(companyId, pipelineId, effectiveAgentId, new Set(kpiList.map(k => k.agent_id)));
  const kpiListPrecedente = useMemo(
    () => (pureCallCenter.size ? rawKpiPrecedente.filter((k) => !pureCallCenter.has(k.agent_id)) : rawKpiPrecedente),
    [rawKpiPrecedente, pureCallCenter],
  );

  // Lazy load trend — only when overview or trend tab is active
  const needsTrend = activeTab === "overview" || activeTab === "trend";
  const { data: trend = [], isError: erroreTrend, refetch: riprovaTrend } = useVendorTrend(
    fine.getFullYear(),
    effectiveAgentId,
    needsTrend,
    pipelineId,
  );
  const { data: funnel = [], isError: erroreFunnel, refetch: riprovaFunnel } = useVendorFunnel(inizio, fine, effectiveAgentId, pipelineId);
  const { data: integrationHealth = null, isLoading: isIntegrationLoading, isError: erroreIntegrazione, refetch: riprovaIntegrazione } =
    useVendorIntegrationHealth(inizio, fine, effectiveAgentId, pipelineId);
  // Una lettura fallita non è «nessun dato»: prima le schede dicevano «Nessun
  // dato disponibile per il periodo» e la diagnosi «in controllo».
  const nonArrivati = [
    erroreKpi && t("i numeri dei venditori"),
    erroreFunnel && t("il funnel"),
    erroreTrend && t("l'andamento mensile"),
    erroreIntegrazione && t("il controllo del CRM"),
  ].filter(Boolean) as string[];
  const riprova = () => {
    if (erroreKpi) void riprovaKpi();
    if (erroreFunnel) void riprovaFunnel();
    if (erroreTrend) void riprovaTrend();
    if (erroreIntegrazione) void riprovaIntegrazione();
  };

  const kpiSelected = agentId !== "tutti"
    ? kpiList.find(k => k.agent_id === agentId) ?? null
    : aggregateTeamKPI(kpiList);
  const kpiPrecedente = agentId !== "tutti"
    ? kpiListPrecedente.find(k => k.agent_id === agentId) ?? null
    : aggregateTeamKPI(kpiListPrecedente);

  const agenti = kpiList.map(k => ({ id: k.agent_id, nome: k.nome_agente }));

  // Export data
  const exportRows = useMemo(() =>
    kpiList.filter(k => !effectiveAgentId || k.agent_id === effectiveAgentId).map(k => {
      const row: Record<string, string> = {};
      EXPORT_COLUMNS.forEach(c => { row[c.key] = String((k as any)[c.key] ?? ""); });
      return row;
    }),
    [kpiList, effectiveAgentId]
  );

  return (
    <div className="space-y-6 max-sm:space-y-3">
      {/* Header — telefono: solo i filtri, senza riquadro, titolo (lo dice la scheda), obiettivi né export */}
      <Card className="max-sm:border-0 max-sm:bg-transparent max-sm:shadow-none">
        <CardHeader className="max-sm:p-0">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="max-sm:hidden">
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                {t("Performance Venditori")}
              </CardTitle>
              <CardDescription className="mt-1">
                {t("Analisi KPI da Opportunità, Contatti e Appuntamenti")}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {permessi.isAdmin && (
                <Button variant="outline" className="h-10 gap-1.5 max-sm:hidden" onClick={() => setObiettiviAperti(true)}>
                  <Target className="h-4 w-4" />
                  {t("Obiettivi")}
                </Button>
              )}
              <ReportExportMenu
                rows={exportRows}
                columns={EXPORT_COLUMNS}
                filenameBase={`report-venditori-${shared?.label.replaceAll("/", "-") ?? periodKey}${pipelineId ? "-pipeline" : ""}`}
                disabled={isLoading}
              />
              {pipelines.length > 1 && (
                <Select value={pipelineId ?? "tutte"} onValueChange={setPipelineId}>
                  <SelectTrigger className="w-[200px] max-sm:w-full" aria-label={t("Pipeline")}>
                    <SelectValue placeholder={t("Pipeline")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="tutte">{t("Tutte le pipeline")}</SelectItem>
                    {pipelines.map((p: { id: string; name: string }) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Select value={agentId} onValueChange={setAgentId}>
                <SelectTrigger className="w-[200px] max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
                  <SelectValue placeholder={t("Seleziona agente")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="tutti">{t("👥 Tutti gli agenti")}</SelectItem>
                  {agenti.map(a => (
                    <SelectItem key={a.id} value={a.id}>{a.nome}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!shared && <Select value={periodKey} onValueChange={setPeriodKey}>
                <SelectTrigger className="w-[180px] max-sm:w-auto max-sm:min-w-0 max-sm:flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VENDOR_PERIODS.map(p => (
                    <SelectItem key={p.value} value={p.value}>{t(p.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>}
              {!shared && periodKey === "custom" && (
                <div className="flex items-center gap-1.5 max-sm:w-full">
                  <input
                    type="date"
                    value={customFrom}
                    max={customTo || undefined}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    aria-label={t("Data inizio")}
                    className="h-10 rounded-md border border-border px-2 text-sm text-muted-foreground max-sm:min-w-0 max-sm:flex-1"
                  />
                  <span className="text-muted-foreground/80">→</span>
                  <input
                    type="date"
                    value={customTo}
                    min={customFrom || undefined}
                    onChange={(e) => setCustomTo(e.target.value)}
                    aria-label={t("Data fine")}
                    className="h-10 rounded-md border border-border px-2 text-sm text-muted-foreground max-sm:min-w-0 max-sm:flex-1"
                  />
                </div>
              )}
            </div>
          </div>
        </CardHeader>
      </Card>

      {nonArrivati.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-400">
          <span>{t("Non sono arrivati {nonArrivati}: quello che manca non è uno zero.", { nonArrivati: nonArrivati.join(", ") })}</span>
          <Button size="sm" variant="outline" onClick={riprova}>{t("Riprova")}</Button>
        </div>
      )}

      {/* Sub-tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="max-w-full justify-start overflow-x-auto max-sm:w-full">
          <TabsTrigger value="overview" className="gap-1.5 max-sm:flex-1">
            <BarChart3 className="h-4 w-4 max-sm:hidden" /> {t("Panoramica")}
          </TabsTrigger>
          <TabsTrigger value="ranking" className="gap-1.5 max-sm:flex-1">
            <Users className="h-4 w-4 max-sm:hidden" />
            <span className="max-sm:hidden">{t("Ranking Agenti")}</span>
            <span className="sm:hidden">{t("Classifica")}</span>
          </TabsTrigger>
          <TabsTrigger value="trend" className="gap-1.5 max-sm:hidden">
            <TrendingUp className="h-4 w-4" /> {t("Trend Temporale")}
          </TabsTrigger>
          <TabsTrigger value="confronto" className="gap-1.5 max-sm:hidden">
            <GitCompareArrows className="h-4 w-4" /> {t("Confronto")}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-6 mt-4 max-sm:mt-3 max-sm:space-y-3">
          {erroreKpi ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {t("I numeri dei venditori non sono arrivati: riprova dal pulsante qui sopra.")}
              </CardContent>
            </Card>
          ) : (
            <>
            <KPISection
              kpi={kpiSelected}
              isLoading={isLoading}
              precedente={kpiPrecedente}
              etichettaPrecedente={etichettaPrecedente}
            />

            {!isLoading && <PipelineOggi stato={aperte} />}
            <ObiettivoTeam kpiList={kpiList} obiettivi={obiettivi} agentId={agentId} />

            {!erroreIntegrazione && (!aperte.enabled || aperte.dati) && (
              <VendorOperationalDiagnosis
                kpi={kpiSelected}
                integration={integrationHealth && aperte.dati ? { ...integrationHealth, staleOpenOpportunities: aperte.dati.gruppi["Priorità"].length } : integrationHealth}
                isLoading={isLoading || isIntegrationLoading}
              />
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 max-sm:gap-3">
              <AppuntamentiScorecard kpi={kpiSelected} isLoading={isLoading} />
              <TempisticheScorecard kpi={kpiSelected} isLoading={isLoading} />
              {agentId !== "tutti" && kpiList.length > 1 ? (
                <AgentRadarProfile selected={kpiSelected} all={kpiList} />
              ) : (
                <Card className="max-sm:hidden">
                  <CardHeader>
                    <CardTitle className="text-base">{t("Profilo Radar")}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm text-muted-foreground">
                      {t("Seleziona un singolo agente per visualizzare il profilo radar rispetto alla media del team.")}
                    </p>
                  </CardContent>
                </Card>
              )}
            </div>

            <VenditoriFunnel stages={funnel} />

            <VenditoriInsights kpi={kpiSelected} trend={trend} kpiList={kpiList} />
            </>
          )}
        </TabsContent>

        <TabsContent value="ranking" className="mt-4 max-sm:mt-3">
          {erroreKpi ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {t("La classifica non è arrivata: riprova dal pulsante qui sopra.")}
              </CardContent>
            </Card>
          ) : (
            <VenditoriRanking
              kpiList={kpiList}
              isLoading={isLoading}
              obiettivi={obiettivi}
              onApriVenditore={(id) =>
                navigate(`/azienda/marketing/opportunita?assigned_to=${id}${pipelineId ? `&pipeline=${pipelineId}` : ""}`)
              }
            />
          )}
        </TabsContent>

        <TabsContent value="trend" className="mt-4">
          <VenditoriTrend trend={trend} agentId={agentId} />
        </TabsContent>

        <TabsContent value="confronto" className="mt-4">
          <VenditoriConfronto kpiList={kpiList} />
        </TabsContent>
      </Tabs>

      <ObiettiviVenditoriDialog
        aperto={obiettiviAperti}
        onCambiaApertura={setObiettiviAperti}
        venditori={kpiList.map((k) => ({ id: k.agent_id, nome: k.nome_agente }))}
      />
    </div>
  );
};

export default VenditoriPerformanceReport;
