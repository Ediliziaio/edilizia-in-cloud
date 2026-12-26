import { schedaReport } from "@/lib/reporting/reportRows";
import { ReportPeriod } from "@/components/reporting/ReportPeriod";
import { lazy, Suspense, useEffect } from "react";
import { useSearchParams } from "react-router-dom";
import { Handshake, Loader2, Megaphone, PhoneCall, PieChart, Search, Sun, Trophy } from "lucide-react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import FacebookAdsReport from "@/components/reporting/facebook-ads/FacebookAdsReport";
import VenditoriPerformanceReport from "@/components/reporting/venditori/VenditoriPerformanceReport";
import CallCenterReport from "@/components/reporting/callcenter/CallCenterReport";
import GoogleAdsReport from "@/components/reporting/google-ads/GoogleAdsReport";
import { CrmSalesReportPanel } from "@/components/reporting/crm-sales/CrmSalesReportPanel";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// «Oggi» è l'ex pagina Sales OS (25/11/2026): due pagine di numeri commerciali con
// regole diverse confondevano. Si carica solo quando la scheda è aperta.
const SalesOSDashboard = lazy(() => import("@/pages/azienda/marketing/SalesOSDashboard"));

// `breve`: etichetta sul telefono. Meta e Google (report di campagna, grafici
// larghi) restano al computer.
// `oggi`: la vede chi ha Sales OS (permesso canViewSalesOs + funzione sales_os);
// le altre chi ha la Reportistica (canViewMarketingReports), come prima.
const TABS = [
  { key: "oggi", label: "Oggi", breve: "Oggi", oggi: true, icona: Sun },
  { key: "crm-vendite", label: "CRM e vendite", breve: "CRM", icona: Handshake },
  { key: "calls", label: "Call center", breve: "Call center", icona: PhoneCall },
  { key: "venditori", label: "Venditori", breve: "Venditori", icona: Trophy },
  { key: "facebook-ads", label: "Meta Business Manager", soloComputer: true, icona: Megaphone },
  { key: "google-ads", label: "Google Ads", soloComputer: true, icona: Search },
] as const;

type SchedaReport = (typeof TABS)[number];

/** `senzaTitolo`: nell'area superadmin il titolo è già nella testata della pagina, e «Oggi» è la sezione «Previsioni» accanto. */
const ReportisticaPage = ({ senzaTitolo = false }: { senzaTitolo?: boolean }) => {
  const tr = useT();
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobile = useIsMobile();
  const { isScopriPlan } = useSubscriptionLimits({ includeUsageCounts: false });
  const permissions = usePermissions();
  const salesOs = useFeatureAccess("sales_os");

  const puoOggi = !senzaTitolo && permissions.canViewSalesOs && (salesOs.isEnabled || salesOs.isPreview);
  // La rotta lascia entrare con l'uno o con l'altro permesso: le schede dei report si
  // tolgono solo a chi è entrato per Sales OS senza avere la Reportistica (l'area
  // superadmin, che passa da AdminMarketingReportistica, le vede come prima).
  const puoReport = permissions.canViewMarketingReports || !permissions.canViewSalesOs;
  // Il muro del piano Scopri copriva la Reportistica, non Sales OS (che aveva solo la
  // sua funzione di piano): «Oggi» resta visibile anche lì.
  const reportBloccati = isScopriPlan;

  const schede = TABS.filter((tab: SchedaReport) => ("oggi" in tab ? puoOggi : puoReport));
  const defaultTab = schede[0]?.key ?? "crm-vendite";
  const requestedTab = searchParams.get("tab") || defaultTab;
  const schedaRichiesta = schede.find((tab) => tab.key === requestedTab);
  // Finché permessi e piano non sono letti non si riscrive l'indirizzo: un link a
  // «?tab=oggi» tornerebbe a «CRM e vendite» prima di sapere se si può.
  const pronto = !permissions.isLoading && !salesOs.isLoading;
  const isValidRequestedTab = Boolean(schedaRichiesta);
  const activeTab =
    isValidRequestedTab && !(isMobile && schedaRichiesta && "soloComputer" in schedaRichiesta) ? requestedTab : defaultTab;

  const parametri = searchParams.toString();
  function cambiaScheda(tab: string) {
    setSearchParams(schedaReport(parametri, requestedTab, tab));
  }

  useEffect(() => {
    if (pronto && !isValidRequestedTab) {
      setSearchParams(schedaReport(parametri, requestedTab, defaultTab), { replace: true });
    }
  }, [pronto, isValidRequestedTab, defaultTab, parametri, requestedTab, setSearchParams]);

  if (reportBloccati && !puoOggi) return <UpgradeScopriWall type="report" inline />;

  const muro = <UpgradeScopriWall type="report" inline />;

  const pannelli = (
    <>
    {puoOggi && (
      <TabsContent value="oggi" className="mt-0">
        <Suspense
          fallback={
            <div className="flex items-center justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          }
        >
          <SalesOSDashboard />
        </Suspense>
      </TabsContent>
    )}

    {puoReport && (
      <>
        <TabsContent value="facebook-ads" className="mt-0">
          {reportBloccati ? muro : <FacebookAdsReport />}
        </TabsContent>

        <TabsContent value="google-ads" className="mt-0">
          {reportBloccati ? muro : <GoogleAdsReport />}
        </TabsContent>

        <TabsContent value="crm-vendite" className="mt-0">
          {reportBloccati ? muro : <ReportPeriod><CrmSalesReportPanel daysBack={180} /></ReportPeriod>}
        </TabsContent>

        <TabsContent value="venditori" className="mt-0">
          {reportBloccati ? muro : <ReportPeriod><VenditoriPerformanceReport /></ReportPeriod>}
        </TabsContent>

        <TabsContent value="calls" className="mt-0">
          {reportBloccati ? muro : <ReportPeriod><CallCenterReport /></ReportPeriod>}
        </TabsContent>
      </>
    )}
    </>
  );
  // Da telefono le due schede delle campagne non ci sono e «CRM e vendite» si accorcia.
  const voci = schede
    .filter((s) => !isMobile || !("soloComputer" in s))
    .map((s) => ({ id: s.key, label: isMobile && "breve" in s ? tr(s.breve) : tr(s.label), icon: s.icona }));

  // Nell'area superadmin titolo e icona sono già nella testata della pagina: qui restano le schede.
  if (senzaTitolo) return (
    <Tabs value={activeTab} onValueChange={cambiaScheda} className="space-y-3">
      <WorkspaceTabs label={tr("Reportistica")} items={voci} selected={activeTab} onCambia={cambiaScheda} />
      {pannelli}
    </Tabs>
  );
  return (
    <PaginaAzienda titolo={<>{tr("Reportistica")}<span className="max-sm:hidden"> {tr("marketing e vendite")}</span></>} icona={PieChart}
      schede={{ label: tr("Reportistica"), voci, scelta: activeTab, onCambia: cambiaScheda }}>
      {pannelli}
    </PaginaAzienda>
  );
};

export default ReportisticaPage;
