import { AlertTriangle, Link2 } from "lucide-react";
import { format } from "date-fns";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { AdsCallCenterReportPanel } from "@/components/reporting/ads-callcenter/AdsCallCenterReportPanel";
import { AdsSalesReportPanel } from "@/components/reporting/ads-sales/AdsSalesReportPanel";
import { AvvisoCampagne, finestraCampagne } from "@/components/reporting/shared/PezziCampagne";
import { Button } from "@/components/ui/button";
import { useAreaNavigate } from "@/hooks/useAreaNavigate";
import { ALL_META_ACCOUNTS, ALL_META_ACCOUNTS_LABEL, useMetaAdsReport } from "@/hooks/useMetaAdsReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import CampaignTable from "./CampaignTable";
import CRMFunnelSection from "./CRMFunnelSection";
import KPIGrid from "./KPIGrid";
import ReportHeader from "./ReportHeader";
import TrendChart from "./TrendChart";

const FacebookAdsReport = () => {
  const t = useT();
  const report = useMetaAdsReport();
  const navigate = useAreaNavigate();
  const vai = (dove: string, nome: string) => <Button onClick={() => navigate(dove)}>{nome}</Button>;

  if (!report.isConnected) return (
    <PaginaVuota icona={Link2} azione={vai("/azienda/impostazioni/integrazioni", t("Collega Meta"))}>
      {t("Collega l'account Meta: qui vedrai quanto spendi e quanti contatti, trattative e contratti ne nascono.")}
    </PaginaVuota>
  );
  if (report.hasTokenError) return (
    <PaginaVuota icona={AlertTriangle} azione={vai("/azienda/impostazioni/integrazioni", t("Riconnetti"))}>
      {t("Il collegamento con Meta è scaduto. Riconnetti l'account per tornare a vedere i numeri.")}
    </PaginaVuota>
  );
  // Collegato ma senza un account scelto: il proxy mostra solo gli account
  // indicati dall'azienda, mai quelli degli altri clienti dello stesso utente Meta.
  if (!report.isLoadingAccounts && report.adAccounts.length === 0) return (
    <PaginaVuota icona={Link2} azione={vai("/azienda/marketing/pubblicita", t("Scegli l'account"))}>
      {t("Indica quale account pubblicitario appartiene a questa azienda: il report mostra solo quello.")}
    </PaginaVuota>
  );

  const ambito = report.level === "ad" && report.drill.adsetId
    ? t("gruppo «{nome}»", { nome: report.drill.adsetName ?? "" })
    : report.level !== "campaign" && report.drill.campaignId
      ? t("campagna «{nome}»", { nome: report.drill.campaignName ?? "" })
      : t("tutto l'account");

  const account = report.adAccounts.length === 1 ? report.adAccounts[0]
    : report.adAccounts.find((a) => a.id === report.selectedAccountId);
  const nomeAccount = report.selectedAccountId === ALL_META_ACCOUNTS && !account ? t(ALL_META_ACCOUNTS_LABEL) : account?.name || account?.id || report.selectedAccountId;
  const finestra = finestraCampagne(report.dateRange);

  // Prima i numeri e il dettaglio campagne → gruppi → inserzioni (quello che si
  // viene a cercare), poi l'andamento e i pannelli CRM / call center.
  return (
    <div className="space-y-4 max-sm:space-y-3">
      <ReportHeader report={report} />
      {report.erroreReport && <AvvisoCampagne grave titolo={t("Meta non ha restituito i dati")} righe={[report.erroreReport]} />}
      {report.avvisi.length > 0 && <AvvisoCampagne titolo={t("Report parziale: Meta non ha restituito alcuni dati")} righe={report.avvisi} />}
      {/* Senza risposta da Meta non si mostrano zeri. */}
      {!report.erroreReport && (
        <>
          <p className="px-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{nomeAccount}</span> · {ambito}
            {report.aggiornatoAlle && ` · ${t("dati Meta delle {ora}", { ora: format(new Date(report.aggiornatoAlle), "HH:mm") })}`}
          </p>
          <KPIGrid kpis={report.kpis} kpisPrev={report.kpisPrev} isLoading={report.isLoading} isLoadingCrm={report.isLoadingCrm} />
          <CampaignTable report={report} />
          <TrendChart dailySeries={report.dailySeries} isLoading={report.isLoading} />
        </>
      )}
      <CRMFunnelSection dateRange={report.dateRange} isConnected={report.isConnected} />
      <AdsSalesReportPanel provider="meta" finestra={finestra} compact />
      <AdsCallCenterReportPanel provider="meta" finestra={finestra} compact />
    </div>
  );
};

export default FacebookAdsReport;
