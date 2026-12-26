/**
 * Controllo di Gestione — pagina principale del modulo MP-CG-05.
 *
 * Sette sezioni, una domanda per vista: vedi SEZIONI_PAGINA.
 *
 * Gating:
 *  - permessi: canViewControlloGestione
 *  - feature flag: controllo_gestione_v1
 */
import { PieChart } from "lucide-react";
import { EsportaMenu } from "@/components/controllo-gestione/ui/EsportaMenu";
import { SEZIONI, SEZIONI_CON_SALDI } from "@/lib/controlloGestione/esportaTutto";
import { puoPrecaricare } from "@/lib/puoPrecaricare";
import { lazyWithRetry } from "@/lib/lazyWithRetry";
import { ErrorBlock } from "@/components/controllo-gestione/ui/ErrorBlock";
import { useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { DashboardSelectorBar } from "@/components/dashboard/DashboardSelectorBar";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { FilterBar, type CGFilters } from "@/components/controllo-gestione/FilterBar";
import { AddonNotActivePlaceholder } from "@/components/controllo-gestione/AddonNotActivePlaceholder";
import { TabDashboard } from "@/components/controllo-gestione/tabs/TabDashboard";
import { VisteElenco } from "@/components/orders/BarraElenco";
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
 * Le pagine sono diciassette ma le domande sono poche (25/12/2026): sette sezioni, e dentro ognuna le sue viste.
 * Ogni vista ha la domanda a cui risponde, scritta in testa. Gli indirizzi sono quelli di prima.
 */
type Vista = { tab: CGTab; nome: string; domanda: string; /** Valore di `?ceView=` per le viste del conto economico. */ ce?: string };
type Sezione = { id: string; label: string; viste: Vista[]; /** Sotto i 1280px va in «Altro». */ inMenu?: boolean };
const SEZIONI_PAGINA: Sezione[] = [
  { id: "riepilogo", label: "Riepilogo", viste: [{ tab: "dash", nome: "Riepilogo", domanda: "" }] },
  { id: "conto", label: "Conto economico", viste: [
    { tab: "ce", nome: "Anno", domanda: "Sto guadagnando?" },
    { tab: "ce", ce: "mensile", nome: "Mese per mese", domanda: "In quali mesi guadagno?" },
    { tab: "ce", ce: "confronto", nome: "Anni a confronto", domanda: "Va meglio degli anni prima?" },
    { tab: "ce", ce: "bep", nome: "Pareggio", domanda: "Quanto devo fatturare?" },
  ] },
  { id: "cantieri", label: "Cantieri", viste: [
    { tab: "commesse", nome: "Commesse", domanda: "Dove guadagno e dove perdo?" },
    { tab: "prodotti", nome: "Materiali", domanda: "Quanto mi resta sui materiali?" },
  ] },
  { id: "cassa", label: "Cassa e patrimonio", viste: [
    { tab: "cashflow", nome: "Cassa", domanda: "Quanti soldi ho e quanti ne avrò?" },
    { tab: "pfn", nome: "Debiti e scadenze", domanda: "Quanto devo e a chi?" },
    { tab: "sp", nome: "Patrimonio", domanda: "Quanto vale l'azienda?" },
  ] },
  { id: "budget", label: "Budget e scenari", viste: [
    { tab: "budget", nome: "Budget", domanda: "Sto rispettando gli obiettivi?" },
    { tab: "piano", nome: "Prossimi anni", domanda: "Come andrà nei prossimi anni?" },
  ] },
  { id: "banca", label: "Banca e indici", inMenu: true, viste: [
    { tab: "rating", nome: "Rating", domanda: "Come mi vede la banca?" },
    { tab: "indici", nome: "Indici", domanda: "L'azienda è in equilibrio?" },
    { tab: "pdf", nome: "Documento per la banca", domanda: "Cosa porto in banca?" },
  ] },
  { id: "dati", label: "Dati e impostazioni", inMenu: true, viste: [
    { tab: "health", nome: "Controllo dei dati", domanda: "Posso fidarmi di questi numeri?" },
    { tab: "config", nome: "Classificazione", domanda: "Dove finisce ogni costo?" },
  ] },
];
const TELEFONO: Partial<Record<CGTab, string>> = { dash: "Riepilogo", cashflow: "Cassa", commesse: "Cantieri" };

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

const CHIAVI_PERIODO = ["anno", "periodo", "mese"] as const;
const RICORDO = "eic-controllo-gestione-periodo";

/**
 * Anno e periodo stanno nell'indirizzo: aprendo una commessa e tornando indietro si ritrovano. Un collegamento
 * interno che non li porta riprende gli ultimi scelti in questa scheda del browser.
 */
function usePeriodoNellIndirizzo(): [CGFilters, (f: CGFilters) => void] {
  const [parametri, setParametri] = useSearchParams();
  const [scenarioId, setScenarioId] = useState<string | null>(null);
  const testo = CHIAVI_PERIODO.map((k) => parametri.get(k) ?? "").join("|");
  const filtri = useMemo<CGFilters>(() => {
    const oggi = new Date();
    let [anno, periodo, mese] = testo.split("|");
    if (!anno && !periodo && !mese) {
      try { [anno = "", periodo = "", mese = ""] = (sessionStorage.getItem(RICORDO) ?? "").split("|"); } catch { /* memoria del browser spenta */ }
    }
    const a = Number(anno), m = Number(mese);
    return {
      anno: a >= oggi.getFullYear() - 2 && a <= oggi.getFullYear() + 1 ? a : oggi.getFullYear(),
      periodo: periodo === "ytd" || periodo === "mese" ? periodo : "annuale",
      mese: m >= 1 && m <= 12 ? m : oggi.getMonth() + 1,
      scenarioId,
    };
  }, [testo, scenarioId]);
  const cambia = (f: CGFilters) => {
    setScenarioId(f.scenarioId);
    const q = new URLSearchParams(parametri);
    q.set("anno", String(f.anno));
    if (f.periodo === "annuale") { q.delete("periodo"); q.delete("mese"); } else { q.set("periodo", f.periodo); q.set("mese", String(f.mese)); }
    try { sessionStorage.setItem(RICORDO, [f.anno, f.periodo, f.mese].join("|")); } catch { /* memoria del browser spenta */ }
    if (q.toString() !== parametri.toString()) setParametri(q, { replace: true });
  };
  return [filtri, cambia];
}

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

  // Tab attiva derivata dall'URL (deep-link friendly)
  const tabFromUrl: CGTab = useMemo(() => {
    const seg = location.pathname.split("/").filter(Boolean).pop();
    if (!seg || seg === "controllo-gestione") return "dash";
    return URL_TO_TAB[seg] ?? "dash";
  }, [location.pathname]);
  // La scheda attiva È l'indirizzo: niente copia nello stato da tenere in
  // pari con un effetto (indietro/avanti e link dalla barra laterale vanno da soli).
  const activeTab = tabFromUrl;
  // Anno e periodo seguono l'utente da una vista all'altra; il resto (filtri di una vista) no.
  const vai = (vista: Vista) => {
    const q = new URLSearchParams();
    const ora = new URLSearchParams(location.search);
    for (const k of CHIAVI_PERIODO) if (ora.get(k)) q.set(k, ora.get(k)!);
    if (vista.ce) q.set("ceView", vista.ce);
    navigate({ pathname: `/azienda/controllo-gestione/${TAB_TO_URL[vista.tab]}`, search: q.toString() });
  };

  const [filters, setFilters] = usePeriodoNellIndirizzo();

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
  // Per gli esercizi chiusi il rendiconto non usa il previsionale.
  const prepara = activeTab === "dash" && filters.anno >= new Date().getFullYear() && !flagsLoading && !featureLoadFailed &&
    !permissions.isLoading && !permissions.loadError && permissions.canViewControlloGestione &&
    permissions.canViewBankBalances && isFeatureEnabled("controllo_gestione_v1");
  useEffect(() => {
    if (!prepara || !azienda) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        if (cancelled || document.hidden || !puoPrecaricare()) return;
        const [{ loadForecastDataset }, { dayKey }] = await Promise.all([
          import("@/hooks/useForecastLedger"),
          import("@/lib/finance/forecastLedger"),
        ]);
        if (cancelled || document.hidden) return;
        const today = dayKey(new Date());
        await queryClient.prefetchQuery({
          queryKey: ["cashflow", "ledger", azienda, today],
          queryFn: () => loadForecastDataset(azienda, today),
          staleTime: 5 * 60_000,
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
  const tabVisibile: CGTab = cg.tab(tabRichiesta) ? tabRichiesta : (SEZIONI_PAGINA.flatMap((x) => x.viste).find((v) => cg.tab(v.tab))?.tab ?? "dash");
  const anniDisponibili = [0, 1, 2, 3].map((d) => new Date().getFullYear() - 2 + d);
  // «Scarica tutto»: le sezioni che le schede mostrano a questo utente (senza il permesso sui
  // saldi bancari restano fuori quelle che li contengono, come nelle schede).
  const sezioniScaricabili = SEZIONI.map((x) => x.chiave).filter(
    (k) => permissions.canViewBankBalances || !SEZIONI_CON_SALDI.includes(k));
  // Solo le viste consentite: una sezione senza viste non compare.
  const sezioniVisibili = SEZIONI_PAGINA.map((x) => ({ ...x, viste: x.viste.filter((v) => cg.tab(v.tab)) })).filter((x) => x.viste.length > 0);
  // Un valore di `ceView` che non esiste apre la vista «Anno», come nella scheda.
  const sezione = sezioniVisibili.find((x) => x.viste.some((v) => v.tab === tabVisibile)) ?? sezioniVisibili[0] ?? SEZIONI_PAGINA[0];
  const vista = sezione.viste.find((v) => v.tab === tabVisibile && (v.ce ?? null) === (tabVisibile === "ce" ? vistaCE : null))
    ?? sezione.viste.find((v) => v.tab === tabVisibile) ?? sezione.viste[0];
  const apriSezione = (id: string) => {
    const x = sezioniVisibili.find((y) => y.id === id);
    if (x) vai((isMobile && x.viste.find((v) => TELEFONO[v.tab])) || x.viste[0]);
  };
  const inBarra = sezioniVisibili.filter((x) => (isMobile ? x.viste.some((v) => TELEFONO[v.tab]) : !(x.inMenu && sotto1280)));
  const nelMenu = isMobile ? [] : sezioniVisibili.filter((x) => !inBarra.includes(x));
  const senzaSaldi = <p className="p-4 text-sm text-muted-foreground">{t("Per questa analisi serve il permesso «Saldi bancari e liquidità».")}</p>;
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
      showPeriodo={activeTab === "ce" && (vista.ce ?? "") === ""}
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
        {cg.tab("pdf") && <EsportaMenu anno={filters.anno} sezioni={sezioniScaricabili} titolo={t("Controllo di gestione")} label={isMobile ? "" : t("Scarica tutto il {anno}", { anno: String(filters.anno) })} />}
      </>}
      schede={{
        label: t("Controllo di Gestione"), scelta: sezione.id, onCambia: apriSezione,
        voci: inBarra.map((x) => ({ id: x.id, icon: PieChart, label: t((isMobile && TELEFONO[x.viste.find((v) => TELEFONO[v.tab])!.tab]) || x.label) })),
        menu: nelMenu.length === 0 ? undefined : {
          etichetta: t("Altro"), onCambia: apriSezione, gruppi: [{ voci: nelMenu.map((x) => ({ id: x.id, label: t(x.label) })) }],
        },
      }}>
          {soloDesktop && (
            <p role="status" className="mb-3 rounded-lg bg-muted px-3 py-2 text-sm">
              {t("La sezione {scheda} è disponibile su schermi più grandi.", {
                scheda: t(SEZIONI_PAGINA.flatMap((x) => x.viste).find((v) => v.tab === activeTab)?.nome ?? ""),
              })}
            </p>
          )}
          {vista.domanda && (
            <div className="flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 print:hidden">
              <h2 className="text-base font-semibold leading-6 text-foreground">{t(vista.domanda)}</h2>
              {!isMobile && (
                <VisteElenco label={t(sezione.label)} valore={String(sezione.viste.indexOf(vista))}
                  onCambia={(i) => vai(sezione.viste[Number(i)])}
                  viste={sezione.viste.map((v, i) => ({ id: String(i), nome: t(v.nome) }))} />
              )}
            </div>
          )}
          <Suspense fallback={loading}>
          <TabsContent value={sezione.id} className="mt-0">
          {tabVisibile === "dash" && (<>
            {permissions.canViewBankBalances ? <TabDashboard key={filters.anno} anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "ce" && (<>
            <TabCERiclassificato
              anno={filters.anno}
              meseDa={periodoRange.meseDa}
              meseA={periodoRange.meseA}
            />
          </>)}
          {tabVisibile === "sp" && (<>
            {permissions.canViewBankBalances ? <TabStatoPatrimoniale anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "cashflow" && (<>
            {permissions.canViewBankBalances ? <TabCashFlow anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "pfn" && (<>
            {permissions.canViewBankBalances ? <TabPFNDebiti anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "commesse" && (<>
            <TabCommesse anno={filters.anno} />
          </>)}
          {tabVisibile === "prodotti" && (<>
            <TabProdotti anno={filters.anno} />
          </>)}
          {tabVisibile === "budget" && (<>
            <TabBudget anno={filters.anno} />
          </>)}
          {tabVisibile === "indici" && (<>
            {permissions.canViewBankBalances ? <TabIndiciAvanzati anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "health" && (<>
            {permissions.canViewBankBalances ? <TabHealthCheck anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "piano" && (<>
            <TabPianoIndustriale scenarioId={filters.scenarioId} onClearScenarioFilter={() => setFilters({ ...filters, scenarioId: null })} />
          </>)}
          {tabVisibile === "rating" && (<>
            {permissions.canViewBankBalances ? <TabRatingBancario anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "pdf" && (<>
            {permissions.canViewBankBalances ? <TabPacchettoBanca key={filters.anno} anno={filters.anno} /> : senzaSaldi}
          </>)}
          {tabVisibile === "config" && (<>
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
          </>)}
          </TabsContent>
          </Suspense>
    </PaginaAzienda>
  );
}
