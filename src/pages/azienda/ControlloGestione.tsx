/**
 * Controllo di Gestione — pagina principale del modulo MP-CG-05.
 *
 * Tab principali (dashboard-first):
 *  - Dashboard sintetica (KPI + alert)
 *  - CE riclassificato + BEP
 *  - Stato Patrimoniale riclassificato
 *  - Cash Flow Mensile Prospettico
 *  - PFN & Debiti (mutui MLT + aging)
 *  - Commesse (marginalità per cantiere)
 *  - Budget vs Consuntivo + Forecast
 *  - Indici Avanzati (DSO/DPO/DSI + Altman + DSCR + IRES/IRAP)
 *  - Health-check Dati + Riconciliazione commercialista
 *  - Piano industriale (proiezioni 3/5/7 anni)
 *  - Rating bancario
 *  - Pacchetto banca (export PDF)
 *  - Configurazione (classificazione voci + note + aliquote)
 *
 * Gating:
 *  - permessi: canViewControlloGestione
 *  - feature flag: controllo_gestione_v1
 */
import { PieChart } from "lucide-react";
import { EsportaMenu } from "@/components/controllo-gestione/ui/EsportaMenu";
import { SEZIONI, SEZIONI_CON_SALDI } from "@/lib/controlloGestione/esportaTutto";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { DashboardSelectorBar } from "@/components/dashboard/DashboardSelectorBar";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { FilterBar, type CGFilters } from "@/components/controllo-gestione/FilterBar";
import { AddonNotActivePlaceholder } from "@/components/controllo-gestione/AddonNotActivePlaceholder";
import { TabDashboard } from "@/components/controllo-gestione/tabs/TabDashboard";
import { useIsMobile } from "@/hooks/use-mobile";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useControlloGestioneAuthorization } from "@/hooks/useControlloGestioneAuthorization";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TabCERiclassificato = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabCERiclassificato"));
const TabStatoPatrimoniale = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabStatoPatrimoniale"));
const TabPianoIndustriale = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabPianoIndustriale"));
const TabRatingBancario = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabRatingBancario"));
const TabPacchettoBanca = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabPacchettoBanca"));
const TabConfigurazione = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabConfigurazione"));
const CategorieCassaConfig = lazyWithRetry(() => import("@/components/controllo-gestione/CategorieCassaConfig"));
const TabCashFlow = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabCashFlow"));
const TabPFNDebiti = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabPFNDebiti"));
const TabCommesse = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabCommesse"));
const TabProdotti = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabProdotti"));
const TabBudget = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabBudget"));
const TabIndiciAvanzati = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabIndiciAvanzati"));
const TabHealthCheck = lazyWithRetry(() => import("@/components/controllo-gestione/tabs/TabHealthCheck"));

/**
 * Su telefono tre schede su quattordici: il riepilogo, la cassa e le commesse
 * si leggono a colpo d'occhio; bilanci riclassificati, indici, rating, piano
 * industriale, pacchetto per la banca (un PDF) e configurazione sono lavoro
 * da scrivania. Un indirizzo diretto a un'altra scheda apre il riepilogo.
 */
const TAB_MOBILE: CGTab[] = ["dash", "cashflow", "commesse"];

type CGTab =
  | "dash" | "ce" | "sp" | "cashflow" | "pfn" | "commesse" | "prodotti"
  | "budget" | "indici" | "health" | "piano" | "rating" | "pdf" | "config";

// Mappa segmento URL → tab. Usata per il deep-link dalla sidebar
// (es. /azienda/controllo-gestione/rating → tab "rating").
const URL_TO_TAB: Record<string, CGTab> = {
  dashboard: "dash",
  ce: "ce",
  sp: "sp",
  "cash-flow": "cashflow",
  "pfn-debiti": "pfn",
  commesse: "commesse",
  prodotti: "prodotti",
  budget: "budget",
  indici: "indici",
  health: "health",
  piano: "piano",
  rating: "rating",
  "pacchetto-banca": "pdf",
  configurazione: "config",
};
/**
 * Le schede sono quattordici e non stanno su una riga: quelle che avanzano vanno in «Altro».
 * `da` dice da che larghezza la scheda sta nella barra; "menu" = sempre in «Altro».
 */
type DaScheda = "sempre" | "1280" | "1536" | "menu";
const SCHEDE_DESKTOP: { tab: CGTab; label: string; da: DaScheda }[] = [
  { tab: "dash", label: "Dashboard", da: "sempre" },
  { tab: "ce", label: "CE riclassificato", da: "sempre" },
  { tab: "sp", label: "Stato patrimoniale", da: "1280" },
  { tab: "cashflow", label: "Cash Flow", da: "sempre" },
  { tab: "pfn", label: "PFN & Debiti", da: "1536" },
  { tab: "commesse", label: "Commesse", da: "sempre" },
  { tab: "prodotti", label: "Prodotti & Categorie", da: "menu" },
  { tab: "budget", label: "Budget", da: "1280" },
  { tab: "indici", label: "Indici avanzati", da: "menu" },
  { tab: "health", label: "Controllo dei dati", da: "menu" },
  { tab: "piano", label: "Piano industriale", da: "menu" },
  { tab: "rating", label: "Rating bancario", da: "menu" },
  { tab: "pdf", label: "Pacchetto banca", da: "menu" },
  { tab: "config", label: "Configurazione", da: "menu" },
];
const SCHEDE_TELEFONO: { tab: CGTab; label: string }[] = [
  { tab: "dash", label: "Riepilogo" }, { tab: "cashflow", label: "Cassa" }, { tab: "commesse", label: "Commesse" },
];
const GRUPPI: { titolo: string; schede: CGTab[] }[] = [
  { titolo: "Gestione quotidiana", schede: ["prodotti"] },
  { titolo: "Bilanci e banca", schede: ["sp", "pfn", "indici", "health", "rating", "pdf"] },
  { titolo: "Pianificazione e impostazioni", schede: ["budget", "piano", "config"] },
];

const TAB_TO_URL: Record<CGTab, string> = {
  dash: "dashboard",
  ce: "ce",
  sp: "sp",
  cashflow: "cash-flow",
  pfn: "pfn-debiti",
  commesse: "commesse",
  prodotti: "prodotti",
  budget: "budget",
  indici: "indici",
  health: "health",
  piano: "piano",
  rating: "rating",
  pdf: "pacchetto-banca",
  config: "configurazione",
};

export default function ControlloGestione() {
  const companyId = useEffectiveCompanyId();
  return <AnalisiAzienda key={companyId} />;
}

function AnalisiAzienda() {
  const t = useT();
  const permissions = usePermissions();
  const cg = useControlloGestioneAuthorization();
  const { isFeatureEnabled, isLoading: flagsLoading, featureLoadFailed, retryFeatures } = useFeatureFlags();
  const location = useLocation();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const sotto1280 = useIsMobile(1280);
  const sotto1536 = useIsMobile(1536);

  // Tab attiva derivata dall'URL (deep-link friendly)
  const tabFromUrl: CGTab = useMemo(() => {
    const seg = location.pathname.split("/").filter(Boolean).pop();
    if (!seg || seg === "controllo-gestione") return "dash";
    return URL_TO_TAB[seg] ?? "dash";
  }, [location.pathname]);
  // La scheda attiva È l'indirizzo: niente copia nello stato da tenere in
  // pari con un effetto (indietro/avanti e link dalla barra laterale vanno da soli).
  const activeTab = tabFromUrl;
  const handleTabChange = (v: string) => {
    const tab = v as CGTab;
    navigate(`/azienda/controllo-gestione/${TAB_TO_URL[tab]}`);
  };

  const [filters, setFilters] = useState<CGFilters>(() => {
    const oggi = new Date();
    return {
      anno: oggi.getFullYear(),
      periodo: "annuale",
      mese: oggi.getMonth() + 1,
      scenarioId: null,
    };
  });

  const periodoRange = useMemo(() => {
    if (filters.periodo === "annuale") return { meseDa: 1, meseA: 12 };
    if (filters.periodo === "ytd") return { meseDa: 1, meseA: filters.mese };
    return { meseDa: filters.mese, meseA: filters.mese };
  }, [filters.periodo, filters.mese]);

  const loading = (
    <div role="status" className="flex items-center gap-3 p-5 text-sm text-muted-foreground">
      <span aria-hidden className="size-4 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />
      {t("Caricamento…")}
    </div>
  );
  const queryClient = useQueryClient();
  const azienda = useEffectiveCompanyId();
  const prepara = activeTab === "dash" && !flagsLoading && !featureLoadFailed &&
    !permissions.isLoading && !permissions.loadError && permissions.canViewControlloGestione &&
    permissions.canViewBankBalances && isFeatureEnabled("controllo_gestione_v1");
  useEffect(() => {
    if (!prepara || !azienda) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const { loadForecastDataset } = await import("@/hooks/useForecastLedger");
        const { dayKey } = await import("@/lib/finance/forecastLedger");
        if (cancelled || document.hidden) return;
        const today = dayKey(new Date());
        await queryClient.prefetchQuery({
          queryKey: ["cashflow", "ledger", azienda, today],
          queryFn: () => loadForecastDataset(azienda, today),
          staleTime: 60_000,
        });
      } catch {
        // Il caricamento anticipato non deve mai bloccare la dashboard.
      }
    }, 1200);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [azienda, prepara, queryClient]);

  if (permissions.isLoading) return loading;
  if (permissions.loadError) return <ErrorBlock onRetry={() => window.location.reload()} />;
  if (!permissions.canViewControlloGestione || !cg.any) {
    return <Navigate to="/azienda" replace />;
  }

  if (flagsLoading) return loading;
  if (featureLoadFailed) return <ErrorBlock onRetry={retryFeatures} />;
  if (!isFeatureEnabled("controllo_gestione_v1")) {
    return (
      <div className="flex flex-col h-full">
        <DashboardSelectorBar title={t("Controllo di Gestione")} />
        <AddonNotActivePlaceholder />
      </div>
    );
  }

  const soloDesktop = isMobile && !TAB_MOBILE.includes(activeTab);
  const ingresso = location.pathname.replace(/\/$/, "").endsWith("/controllo-gestione");
  const tabRichiesta: CGTab = soloDesktop || ingresso
    ? permissions.canViewBankBalances ? "dash" : "commesse"
    : activeTab;
  const vistaCE = new URLSearchParams(location.search).get("ceView");
  const tabVisibile: CGTab = cg.tab(tabRichiesta) ? tabRichiesta : (SCHEDE_DESKTOP.find((s) => cg.tab(s.tab))?.tab ?? "dash");
  const anniDisponibili = [0, 1, 2, 3].map((d) => new Date().getFullYear() - 2 + d);
  // «Scarica tutto»: le sezioni che le schede mostrano a questo utente (senza il permesso sui
  // saldi bancari restano fuori quelle che li contengono, come nelle schede).
  const sezioniScaricabili = SEZIONI.map((x) => x.chiave).filter(
    (k) => permissions.canViewBankBalances || !SEZIONI_CON_SALDI.includes(k));
  const schedeVisibili = SCHEDE_DESKTOP.filter((s) => cg.tab(s.tab));
  const inBarra = schedeVisibili.filter((s) => s.da === "sempre" || (s.da === "1280" && !sotto1280) || (s.da === "1536" && !sotto1536));
  const anno = isMobile ? (
    <Select value={String(filters.anno)} onValueChange={(v) => setFilters({ ...filters, anno: Number(v) })}>
      <SelectTrigger className="h-8 w-[4.25rem] gap-1 px-2 text-xs" aria-label={t("Anno")}><SelectValue /></SelectTrigger>
      <SelectContent>
        {anniDisponibili.map((a) => <SelectItem key={a} value={String(a)}>{a}</SelectItem>)}
      </SelectContent>
    </Select>
  ) : (
    <FilterBar
      value={filters}
      onChange={setFilters}
      showScenario={activeTab === "piano"}
      // Periodo/Mese oggi li consuma solo il CE riclassificato: altrove erano
      // controlli morti. Li mostriamo solo dove filtrano davvero.
      showPeriodo={activeTab === "ce" && vistaCE !== "mensile" && vistaCE !== "confronto"}
      annoSoloExport={activeTab === "piano" || activeTab === "config"}
    />
  );

  return (
    <PaginaAzienda titolo={t("Controllo di Gestione")} icona={PieChart}
      filtri={<>
        <DashboardSelectorBar title={t("Controllo di Gestione")} soloSelettore />
        {anno}
      </>}
      azioni={<>
        {cg.tab("pdf") && <EsportaMenu anno={filters.anno} sezioni={sezioniScaricabili} titolo={t("Controllo di gestione")} label={isMobile ? "" : t("Scarica anno {anno}", { anno: String(filters.anno) })} />}
      </>}
      schede={{
        label: t("Controllo di Gestione"), scelta: tabVisibile, onCambia: handleTabChange,
        voci: (isMobile ? SCHEDE_TELEFONO.filter((s) => cg.tab(s.tab)) : inBarra).map((s) => ({ id: s.tab, label: t(s.label), icon: PieChart })),
        menu: isMobile ? undefined : {
          etichetta: t("Altro"), onCambia: handleTabChange,
          gruppi: GRUPPI.map((g) => ({ titolo: t(g.titolo), voci: schedeVisibili
            .filter((s) => g.schede.includes(s.tab) && !inBarra.includes(s)).map((s) => ({ id: s.tab, label: t(s.label) })) })),
        },
      }}>
          {soloDesktop && (
            <p role="status" className="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">
              {t("La sezione {scheda} è disponibile su schermi più grandi.", {
                scheda: t(SCHEDE_DESKTOP.find(s => s.tab === activeTab)?.label ?? ""),
              })}
            </p>
          )}
          <Suspense fallback={loading}>
          <TabsContent value="dash" className="mt-0">
            {permissions.canViewBankBalances ? <TabDashboard key={filters.anno} anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="ce" className="mt-0">
            <TabCERiclassificato
              anno={filters.anno}
              meseDa={periodoRange.meseDa}
              meseA={periodoRange.meseA}
            />
          </TabsContent>
          <TabsContent value="sp" className="mt-0">
            {permissions.canViewBankBalances ? <TabStatoPatrimoniale anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="cashflow" className="mt-0">
            {permissions.canViewBankBalances ? <TabCashFlow anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="pfn" className="mt-0">
            {permissions.canViewBankBalances ? <TabPFNDebiti anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="commesse" className="mt-0">
            <TabCommesse anno={filters.anno} />
          </TabsContent>
          <TabsContent value="prodotti" className="mt-0">
            <TabProdotti anno={filters.anno} />
          </TabsContent>
          <TabsContent value="budget" className="mt-0">
            <TabBudget anno={filters.anno} />
          </TabsContent>
          <TabsContent value="indici" className="mt-0">
            {permissions.canViewBankBalances ? <TabIndiciAvanzati anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="health" className="mt-0">
            {permissions.canViewBankBalances ? <TabHealthCheck anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="piano" className="mt-0">
            <TabPianoIndustriale scenarioId={filters.scenarioId} onClearScenarioFilter={() => setFilters(prev => ({ ...prev, scenarioId: null }))} />
          </TabsContent>
          <TabsContent value="rating" className="mt-0">
            {permissions.canViewBankBalances ? <TabRatingBancario anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="pdf" className="mt-0">
            {permissions.canViewBankBalances ? <TabPacchettoBanca key={filters.anno} anno={filters.anno} /> : <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>}
          </TabsContent>
          <TabsContent value="config" className="mt-0">
            {/* Cassa (cosa entra ed esce dal conto) e competenza (costi e ricavi del
                conto economico) sono due classificazioni distinte: stessa pagina,
                due schede, per non confonderle. */}
            <Tabs defaultValue="cassa" className="space-y-4">
              <TabsList>
                <TabsTrigger value="cassa">{t("Categorie del cash flow")}</TabsTrigger>
                <TabsTrigger value="economico">{t("Voci del conto economico")}</TabsTrigger>
              </TabsList>
              <TabsContent value="cassa" className="mt-0">
                <CategorieCassaConfig />
              </TabsContent>
              <TabsContent value="economico" className="mt-0">
                <TabConfigurazione anno={filters.anno} />
              </TabsContent>
            </Tabs>
          </TabsContent>
          </Suspense>
    </PaginaAzienda>
  );
}
