import { TempiContatto } from "./TempiContatto";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePipelineOggi, PipelineOggi } from "../PipelineOggi";
import { useReportPeriod } from "@/components/reporting/ReportPeriod";
import { useState, useMemo } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Megaphone, PhoneCall, Timer, TrendingUp, type LucideIcon } from "lucide-react";
import { AvvisoDati, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { CosaConta, Approfondimenti } from "@/components/reporting/PezziReport";
import { usePeriodoDate } from "@/hooks/useVendorReport";
import { periodoPrecedente } from "@/lib/reporting/venditoriRegole";
import {
  useCallCenterKPI,
  useCallCenterKPIRange,
  useSpeedToLeadDistribuzione,
  useTrendGiornaliero,
  useFonteLeadPerformance,
  useCallCenterLeadHandling,
  type CallCenterKPI,
} from "@/hooks/useCallCenterReport";
import { LavorazioneLeadPanel } from "./LavorazioneLeadPanel";
import { CallCenterKPISection } from "./CallCenterKPISection";
import { CallCenterInsights } from "./CallCenterInsights";
import { OperatoriConfronto } from "./OperatoriConfronto";
import { SpeedToLeadChart } from "./SpeedToLeadChart";
import { CallCenterTrendChart } from "./CallCenterTrendChart";
import { FonteLeadTable } from "./FonteLeadTable";
import { OperatoriRanking } from "./OperatoriRanking";
import { ReportExportMenu } from "../shared/ReportExportMenu";
import { AdsCallCenterReportPanel } from "@/components/reporting/ads-callcenter/AdsCallCenterReportPanel";
import { CallCenterOperationalDiagnosis } from "./CallCenterOperationalDiagnosis";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { aggregaKpiTeam } from "@/lib/reporting/callCenterNumeri";

const EXPORT_COLUMNS = [
  { key: "nome_operatore", label: "Operatore" },
  { key: "lead_assegnati", label: "Contatti assegnati" },
  { key: "lead_lavorati", label: "Contatti chiamati" },
  { key: "pct_lead_lavorati", label: "Chiamati %" },
  { key: "lead_contattati", label: "Hanno risposto" },
  { key: "tasso_contatto", label: "Hanno risposto %" },
  { key: "tentativi_totali", label: "Chiamate" },
  { key: "avg_speed_to_lead_min", label: "Tempo alla prima chiamata (min)" },
  { key: "appuntamenti_fissati", label: "Appuntamenti" },
  { key: "tasso_app_su_contattati", label: "Appuntamenti su chi risponde %" },
  { key: "tasso_app_su_assegnati", label: "Appuntamenti sui contatti %" },
  { key: "show_up_count", label: "Presentati" },
  { key: "tasso_show_up", label: "Presentati %" },
  { key: "chiamate_per_giorno", label: "Chiamate al giorno" },
  { key: "durata_media_min", label: "Durata media (min)" },
  { key: "giorni_lavorati", label: "Giorni con chiamate" },
];

/**
 * Il KPI del team (tassi sui totali, vedi `aggregaKpiTeam`) o di un operatore
 * solo, dall'elenco per operatore. Lo stesso calcolo per il periodo scelto e per
 * quello prima.
 */
function aggregaKpi(kpiList: CallCenterKPI[] | undefined, operatoreId: string): CallCenterKPI | null {
  if (!kpiList?.length) return null;
  if (operatoreId !== "tutti") {
    return kpiList.find(k => k.operatore_id === operatoreId) ?? null;
  }
  return aggregaKpiTeam(kpiList);
}

/** Fuori dalla Reportistica (senza il periodo in testata) si guarda il mese in corso. */
const PERIODO = "mese" as const;

export default function CallCenterReport() {
  const t = useT();
  const shared = useReportPeriod();
  const [operatoreId, setOperatoreId] = useState<string>("tutti");
  const [subTab, setSubTab] = useState("panoramica");
  // Telefono: due viste (Panoramica e Operatori); grafici, fonti e confronto restano al computer.
  const isMobile = useIsMobile();
  const scheda = isMobile && subTab !== "panoramica" && subTab !== "ranking" ? "panoramica" : subTab;

  const operatore = operatoreId === "tutti" ? undefined : operatoreId;
  const azienda = useEffectiveCompanyId();
  const richiami = usePipelineOggi(scheda === "panoramica" ? azienda : undefined, undefined, undefined, undefined, { operatore });

  // Una lettura sola: l'operatore si sceglie dall'elenco già arrivato.
  const { data: kpiList, isLoading, isError: fallita, refetch: riprova } = useCallCenterKPI(PERIODO);
  // Le altre viste leggono solo quando si aprono.
  const tempi = useSpeedToLeadDistribuzione(PERIODO, operatore, scheda === "speed");
  const giorni = useTrendGiornaliero(PERIODO, operatore, scheda === "trend");
  const fonti = useFonteLeadPerformance(PERIODO, scheda === "fonti");
  const lavorazione = useCallCenterLeadHandling(PERIODO, operatore, scheda === "panoramica");

  const kpi = useMemo(() => aggregaKpi(kpiList, operatoreId), [kpiList, operatoreId]);
  const { inizio, fine } = usePeriodoDate(PERIODO);
  const prima = useMemo(() => periodoPrecedente(inizio, fine, shared ? null : 1), [inizio, fine, shared]);
  const { data: kpiListPrima, isError: confrontoFallito, refetch: riprovaConfronto } = useCallCenterKPIRange(prima.inizio, prima.fine, scheda === "panoramica");
  const kpiPrima = useMemo(() => aggregaKpi(kpiListPrima, operatoreId), [kpiListPrima, operatoreId]);

  const righeExport = useMemo(() =>
    (kpiList ?? []).filter((k) => !operatore || k.operatore_id === operatore)
      .map((k) => Object.fromEntries(EXPORT_COLUMNS.map((c) => [c.key, String(k[c.key as keyof CallCenterKPI] ?? "")]))),
    [kpiList, operatore]
  );
  const nonLetta = (icona: LucideIcon, titolo: string, onRiprova: () => unknown) => (
    <Pannello icona={icona} titolo={titolo}><DatoNonLetto testo={t("Questi dati non sono arrivati: non vuol dire che sono zero.")} onRiprova={() => void onRiprova()} /></Pannello>
  );

  return (
    <div className="space-y-4 max-sm:space-y-3">
      <ComandiPagina
        filtri={(
          <Select value={operatoreId} onValueChange={setOperatoreId}>
            <SelectTrigger className="h-8 w-auto max-w-52 gap-1.5 text-xs" aria-label={t("Operatore")}><SelectValue /></SelectTrigger>
            <SelectContent align="end">
              <SelectItem value="tutti">{t("Tutto il team")}</SelectItem>
              {(kpiList ?? []).filter((k) => k.operatore_id).map((k) => <SelectItem key={k.operatore_id} value={k.operatore_id}>{k.nome_operatore || k.email_operatore}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        azioni={<ReportExportMenu rows={righeExport} columns={EXPORT_COLUMNS} filenameBase={`report-callcenter-${shared?.label.replaceAll("/", "-") ?? PERIODO}`} disabled={isLoading || fallita} />}
      />
      {fallita && <AvvisoDati grave onRiprova={() => void riprova()}>{t("I numeri delle chiamate non sono arrivati.")}</AvvisoDati>}

      <Tabs value={scheda} onValueChange={setSubTab}>
        <TabsList className="max-w-full justify-start overflow-x-auto max-sm:w-full">
          <TabsTrigger value="panoramica" className="max-sm:flex-1">{t("Panoramica")}</TabsTrigger>
          <TabsTrigger value="ranking" className="max-sm:flex-1">{t("Operatori")}</TabsTrigger>
          <TabsTrigger value="speed" className="max-sm:hidden">{t("Tempi di risposta")}</TabsTrigger>
          <TabsTrigger value="trend" className="max-sm:hidden">{t("Giorno per giorno")}</TabsTrigger>
          <TabsTrigger value="fonti" className="max-sm:hidden">{t("Fonti")}</TabsTrigger>
          <TabsTrigger value="confronto" className="max-sm:hidden">{t("Confronto")}</TabsTrigger>
        </TabsList>

        <TabsContent value="panoramica" className="mt-4 space-y-4 max-sm:mt-3 max-sm:space-y-3">
          {confrontoFallito && !fallita && <AvvisoDati onRiprova={() => void riprovaConfronto()}>{t("Il confronto col periodo prima non è arrivato.")}</AvvisoDati>}
          {!fallita && <CallCenterKPISection kpi={kpi} prima={kpiPrima} isLoading={isLoading} />}
          {!fallita && <CosaConta voci={["appuntamentiCallCenter"]} />}
          <div className="grid items-start gap-4 lg:grid-cols-2">
            {!fallita && <CallCenterOperationalDiagnosis kpi={kpi} isLoading={isLoading || (richiami.enabled && !richiami.dati && !richiami.error)} richiamiScaduti={richiami.dati?.gruppi["Richiami scaduti"]?.length ?? null} />}
            <PipelineOggi stato={richiami} />
          </div>
          {lavorazione.isError ? nonLetta(PhoneCall, t("A chi si telefona"), lavorazione.refetch) : <LavorazioneLeadPanel data={lavorazione.data} isLoading={lavorazione.isLoading} />}
          {!fallita && <CallCenterInsights kpi={kpi} />}
          {/* Lead ads e chiamate: le campagne sono di tutto il team, l'operatore non le divide. */}
          <section aria-label={t("Lead ads e chiamate")} className="min-w-0">
            <AdsCallCenterReportPanel provider="all" daysBack={31} finestra={{ da: inizio.toISOString(), a: fine.toISOString() }} />
            {operatore && <p className="mt-1.5 px-1 text-xs text-muted-foreground">{t("Le campagne sono di tutto il team.")}</p>}
          </section>
          {azienda && <Approfondimenti><TempiContatto key={azienda} azienda={azienda} da={inizio.toISOString()} a={fine.toISOString()} operatore={operatore} /></Approfondimenti>}
        </TabsContent>

        <TabsContent value="ranking" className="mt-4 max-sm:mt-3">
          {!fallita && <OperatoriRanking kpiList={kpiList ?? []} isLoading={isLoading} />}
        </TabsContent>
        <TabsContent value="speed" className="mt-4">
          {tempi.isError ? nonLetta(Timer, t("Tempi di risposta"), tempi.refetch) : <SpeedToLeadChart data={tempi.data ?? []} isLoading={tempi.isLoading} />}
        </TabsContent>
        <TabsContent value="trend" className="mt-4">
          {giorni.isError ? nonLetta(TrendingUp, t("Giorno per giorno"), giorni.refetch) : <CallCenterTrendChart data={giorni.data ?? []} isLoading={giorni.isLoading} />}
        </TabsContent>
        <TabsContent value="fonti" className="mt-4">
          {fonti.isError ? nonLetta(Megaphone, t("Fonti"), fonti.refetch) : <FonteLeadTable data={fonti.data ?? []} isLoading={fonti.isLoading} />}
          {operatore && <p className="mt-1.5 px-1 text-xs text-muted-foreground">{t("Le fonti sono di tutto il team.")}</p>}
        </TabsContent>
        <TabsContent value="confronto" className="mt-4">
          {!fallita && <OperatoriConfronto kpiList={kpiList ?? []} />}
        </TabsContent>
      </Tabs>
    </div>
  );
}
