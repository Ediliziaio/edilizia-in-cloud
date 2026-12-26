import { CosaConta } from "@/components/reporting/PezziReport";
import { PipelineOggi, usePipelineOggi } from "@/components/reporting/PipelineOggi";
import { useReportPeriod } from "@/components/reporting/ReportPeriod";
import { useMemo, useState } from "react";
import { useURLFilters } from "@/hooks/useURLFilters";
import { usePipelines } from "@/hooks/useOpportunitiesData";
import { useAreaNavigate } from "@/hooks/useAreaNavigate";
import { AvvisoDati } from "@/components/dashboard/PezziCruscotti";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Target } from "lucide-react";
import {
  usePeriodoDate,
  useVendorKPI,
  useVendorTrend,
  useVendorFunnel,
  useVendorIntegrationHealth,
} from "@/hooks/useVendorReport";
import { format } from "date-fns";
import { aggregateTeamKPI, periodoPrecedente } from "@/lib/reporting/venditoriRegole";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { KPISection } from "./KPISection";
import { AppuntamentiScorecard } from "./AppuntamentiScorecard";
import { TempisticheScorecard } from "./TempisticheScorecard";
import { RispettoAlTeam } from "./RispettoAlTeam";
import { VendorOperationalDiagnosis } from "./VendorOperationalDiagnosis";
import { VenditoriFunnel } from "./VenditoriFunnel";
import { ObiettivoTeam } from "./ObiettivoTeam";
import { VenditoriRanking } from "./VenditoriRanking";
import { VenditoriTrend } from "./VenditoriTrend";
import { VenditoriConfronto } from "./VenditoriConfronto";
import { ReportExportMenu } from "../shared/ReportExportMenu";
import { ObiettiviVenditoriDialog } from "./ObiettiviVenditoriDialog";
import { useObiettiviVenditori } from "@/hooks/useObiettiviVenditori";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const EXPORT_COLUMNS = [
  { key: "nome_agente", label: "Venditore" },
  { key: "opp_totali", label: "Trattative nate nel periodo" },
  { key: "opp_vinte", label: "Vinte" },
  { key: "opp_perse", label: "Perse" },
  { key: "opp_aperte", label: "Aperte" },
  { key: "tasso_chiusura", label: "Vinte su chiuse %" },
  { key: "tasso_conversione", label: "Vinte sulle nate %" },
  { key: "fatturato_generato", label: "Venduto €" },
  { key: "importo_medio_chiusura", label: "Importo medio €" },
  { key: "pipeline_valore", label: "Trattative aperte €" },
  { key: "appuntamenti_fissati", label: "Appuntamenti fissati" },
  { key: "appuntamenti_effettuati", label: "Appuntamenti fatti" },
  { key: "tasso_show_up", label: "Appuntamenti fatti %" },
  { key: "avg_giorni_chiusura", label: "Giorni per vendere" },
  { key: "nuovi_contatti", label: "Nuovi contatti" },
];

const VISTE = ["overview", "ranking", "trend", "confronto"];

const VenditoriPerformanceReport = () => {
  const t = useT();
  // Periodo, venditore e scheda stanno nell'URL: un link mandato a un collega
  // o un ricarica della pagina mostrano gli stessi numeri.
  const { params: filtri, setParam } = useURLFilters({
    agentId: { key: "venditore", defaultValue: "tutti" },
    activeTab: { key: "vista", defaultValue: "overview" },
    pipelineId: { key: "pipeline", defaultValue: "tutte" },
  });
  const agentId = filtri.agentId;
  // Telefono: due viste (Panoramica e Classifica); andamento e confronto sono grafici da computer.
  const isMobile = useIsMobile();
  const activeTab = VISTE.includes(filtri.activeTab) && !(isMobile && (filtri.activeTab === "trend" || filtri.activeTab === "confronto"))
    ? filtri.activeTab
    : "overview";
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
  // Il periodo è quello in testata; da sola la scheda guarda gli ultimi tre mesi.
  const { inizio, fine } = usePeriodoDate("trimestre");
  const effectiveAgentId = agentId === "tutti" ? undefined : agentId;
  // Sempre la lista completa: il venditore si sceglie qui. Chiedendo alla
  // funzione un venditore solo, la tendina restava con lui solo e il confronto col team non poteva comparire.
  const { data: rawKpiList = [], isLoading, isError: erroreKpi, refetch: riprovaKpi } = useVendorKPI(inizio, fine, undefined, true, pipelineId);
  const precedenteRange = useMemo(
    () => periodoPrecedente(inizio, fine, shared ? null : 3),
    [inizio, fine, shared],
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

  // Lazy load trend — solo con la scheda aperta
  const needsTrend = activeTab === "trend";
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
    erroreFunnel && t("le trattative per fase"),
    erroreTrend && t("l'andamento mensile"),
    erroreIntegrazione && t("i collegamenti mancanti"),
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
    <div className="space-y-4 max-sm:space-y-3">
      <ComandiPagina
        filtri={(
          <>
            {pipelines.length > 1 && (
              <Select value={pipelineId ?? "tutte"} onValueChange={setPipelineId}>
                <SelectTrigger className="h-8 w-auto max-w-52 gap-1.5 text-xs" aria-label={t("Pipeline")}><SelectValue /></SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="tutte">{t("Tutte le pipeline")}</SelectItem>
                  {pipelines.map((p: { id: string; name: string }) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Select value={agentId} onValueChange={setAgentId}>
              <SelectTrigger className="h-8 w-auto max-w-52 gap-1.5 text-xs" aria-label={t("Venditore")}><SelectValue /></SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="tutti">{t("Tutti i venditori")}</SelectItem>
                {kpiList.map((k) => <SelectItem key={k.agent_id} value={k.agent_id}>{k.nome_agente}</SelectItem>)}
              </SelectContent>
            </Select>
          </>
        )}
        azioni={(
          <>
            {permessi.isAdmin && <Button variant="outline" size="sm" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} onClick={() => setObiettiviAperti(true)}><Target />{t("Obiettivi")}</Button>}
            <ReportExportMenu rows={exportRows} columns={EXPORT_COLUMNS} filenameBase={`report-venditori-${shared?.label.replaceAll("/", "-") ?? "trimestre"}${pipelineId ? "-pipeline" : ""}`} disabled={isLoading || erroreKpi} />
          </>
        )}
      />

      {nonArrivati.length > 0 && <AvvisoDati grave={erroreKpi} onRiprova={riprova}>{t("Non sono arrivati {nonArrivati}: quello che manca non è uno zero.", { nonArrivati: nonArrivati.join(", ") })}</AvvisoDati>}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="max-w-full justify-start overflow-x-auto max-sm:w-full">
          <TabsTrigger value="overview" className="max-sm:flex-1">{t("Panoramica")}</TabsTrigger>
          <TabsTrigger value="ranking" className="max-sm:flex-1">{t("Classifica")}</TabsTrigger>
          <TabsTrigger value="trend" className="max-sm:hidden">{t("Mese per mese")}</TabsTrigger>
          <TabsTrigger value="confronto" className="max-sm:hidden">{t("Confronto")}</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4 space-y-4 max-sm:mt-3 max-sm:space-y-3">
          {!erroreKpi && (
            <>
              <KPISection kpi={kpiSelected} isLoading={isLoading} precedente={kpiPrecedente} etichettaPrecedente={etichettaPrecedente} />
              <CosaConta voci={["venditeVenditori", "appuntamentiVenditori"]} />
              <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2 lg:items-start">
                {/* Due colonne indipendenti: un riquadro corto non lascia un vuoto accanto a uno lungo.
                    Sul telefono sono una fila sola: da fare, trattative aperte, poi i grafici. */}
                <div className="contents lg:block lg:space-y-4">
                  {!erroreIntegrazione && (!aperte.enabled || !!aperte.dati || aperte.error) && (
                    <VendorOperationalDiagnosis
                      kpi={kpiSelected}
                      integration={integrationHealth && aperte.dati ? { ...integrationHealth, staleOpenOpportunities: aperte.dati.gruppi["Priorità"].length } : integrationHealth}
                      isLoading={isLoading || isIntegrationLoading}
                      trattativeLette={!!aperte.dati}
                    />
                  )}
                  <div className="order-1 empty:hidden"><VenditoriFunnel stages={funnel} /></div>
                  <div className="order-3 empty:hidden"><TempisticheScorecard kpi={kpiSelected} isLoading={isLoading} /></div>
                </div>
                <div className="contents lg:block lg:space-y-4">
                  {!isLoading && <PipelineOggi stato={aperte} />}
                  <ObiettivoTeam kpiList={kpiList} obiettivi={obiettivi} agentId={agentId} />
                  {agentId !== "tutti" && <RispettoAlTeam scelto={kpiSelected} tutti={kpiList} />}
                  <div className="order-2 empty:hidden"><AppuntamentiScorecard kpi={kpiSelected} isLoading={isLoading} /></div>
                </div>
              </div>
            </>
          )}
        </TabsContent>

        <TabsContent value="ranking" className="mt-4 max-sm:mt-3">
          {!erroreKpi && (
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
        <TabsContent value="trend" className="mt-4">{!erroreTrend && <VenditoriTrend trend={trend} agentId={agentId} />}</TabsContent>
        <TabsContent value="confronto" className="mt-4">{!erroreKpi && <VenditoriConfronto kpiList={kpiList} />}</TabsContent>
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
