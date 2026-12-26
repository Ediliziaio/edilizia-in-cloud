import { lazy, Suspense, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { TabsContent } from "@/components/ui/tabs";
import { AccantoPagina, PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { Users, CalendarDays, FileText, MapPin, CalendarCheck, Network, Receipt, FolderOpen, LayoutDashboard, UserRoundSearch, UserRoundCheck, Building2, type LucideIcon } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { usePermissions } from "@/hooks/usePermissions";
// 2026-05-27 (perf fix P0): tab lazy-loaded.
// PRIMA: 12 tab import statici → chunk PersonalePage 559KB (talent-profile,
// charts, calendari, GPS, ecc. tutti caricati anche se l'utente apre solo
// "Timbrature"). Stima riduzione chunk iniziale: 559KB → ~80KB + chunk
// on-demand per il tab cliccato.
const TabRegiaHr = lazy(() => import("./tabs/TabRegiaHr").then(m => ({ default: m.TabRegiaHr })));
const TabOrganigramma = lazy(() => import("./tabs/TabOrganigramma").then(m => ({ default: m.TabOrganigramma })));
const TabUffici = lazy(() => import("./tabs/TabUffici").then(m => ({ default: m.TabUffici })));
const TabTimbrature = lazy(() => import("./tabs/TabTimbrature").then(m => ({ default: m.TabTimbrature })));
const TabPresenze = lazy(() => import("./tabs/TabPresenze").then(m => ({ default: m.TabPresenze })));
const TabRichieste = lazy(() => import("./tabs/TabRichieste").then(m => ({ default: m.TabRichieste })));
const TabSedi = lazy(() => import("./tabs/TabSedi").then(m => ({ default: m.TabSedi })));
const TabFestivita = lazy(() => import("./tabs/TabFestivita").then(m => ({ default: m.TabFestivita })));
const TabProfili = lazy(() => import("./tabs/TabProfili").then(m => ({ default: m.TabProfili })));
const TabCedolini = lazy(() => import("./tabs/TabCedolini").then(m => ({ default: m.TabCedolini })));
const TabGpsPercorsi = lazy(() => import("./tabs/TabGpsPercorsi").then(m => ({ default: m.TabGpsPercorsi })));
const TabDocumenti = lazy(() => import("./tabs/TabDocumenti").then(m => ({ default: m.TabDocumenti })));
const TabCandidati = lazy(() => import("./tabs/TabCandidati").then(m => ({ default: m.TabCandidati })));
import { VistePresenze } from "@/components/personale/VistePresenze";
import { usePermissions } from "@/hooks/usePermissions";
import { useFleetTrackAccess } from "@/hooks/useFleetTrackAccess";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useIsMobile } from "@/hooks/use-mobile";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Telefono: chi c'è oggi, le persone, le presenze, le ferie da approvare; il resto dell'ufficio resta al computer.
const TABS_MOBILE = ["regia", "profili", "presenze", "richieste"];

/**
 * Le schede del personale. Struttura dell'azienda, timbrature e GPS stanno accanto al titolo, dentro la loro scheda.
 * Gli indirizzi (`?tab=`) sono quelli di prima: cambiano solo i nomi.
 */
type Voce = { id: string; label: string; icona: LucideIcon };
const SEZIONI: { id: string; label: string; breve?: string; icona: LucideIcon; dentro?: Voce[] }[] = [
  { id: "regia", label: "Oggi", icona: LayoutDashboard },
  { id: "profili", label: "Persone", icona: Users },
  { id: "presenze", label: "Presenze", icona: CalendarDays },
  { id: "richieste", label: "Ferie e permessi", breve: "Ferie", icona: FileText },
  { id: "cedolini", label: "Paghe", icona: Receipt },
  { id: "documenti", label: "Documenti", icona: FolderOpen },
  { id: "organigramma", label: "Organizzazione", icona: Network, dentro: [
    { id: "organigramma", label: "Organigramma", icona: Network },
    { id: "uffici", label: "Uffici", icona: Building2 },
    { id: "sedi", label: "Sedi", icona: MapPin },
    { id: "festivita", label: "Festività", icona: CalendarCheck },
  ] },
  { id: "candidati", label: "Candidati", icona: UserRoundSearch },
];
/** Le timbrature e i percorsi sono viste di Presenze (`VistePresenze`). */
const DENTRO_PRESENZE = ["timbrature", "gps-percorsi"];

function TabFallback() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-[46px] w-full rounded-xl" />
      <Skeleton className="h-[54px] w-full rounded-xl" />
      <Skeleton className="h-56 w-full rounded-xl" />
    </div>
  );
}

export default function PersonalePage() {
  const companyId = useEffectiveCompanyId();
  const permissions = usePermissions();
  // An isolated site grant must not mount payroll, private HR records or the
  // dashboard queries. Full HR access continues to use the original page.
  if (!permissions.isAdmin && !permissions.canViewPersone)
    return <Suspense fallback={<TabFallback />}><TabSedi key={companyId || "no-company"} /></Suspense>;
  return <PersonaleContent key={companyId || "no-company"} />;
}

function PersonaleContent() {
  const t = useT();
  const hasFleetTrack = useFleetTrackAccess();
  const { isScopriPlan } = useSubscriptionLimits();
  const isMobile = useIsMobile();
  const permessi = usePermissions();
  // Le paghe le vede chi le vedeva già; a un vecchio indirizzo la pagina risponde che sono riservate.
  const vedePaghe = !permessi.isLoading && (!!permessi.isAdmin || !!permessi.canViewBilling);
  const [searchParams, setSearchParams] = useSearchParams();

  const availableTabs = useMemo(() => {
    const tabs = [
      "regia",
      "organigramma",
      "uffici",
      "profili",
      "timbrature",
      "presenze",
      "richieste",
      "sedi",
      "festivita",
      "cedolini",
      "documenti",
      "candidati",
    ];
    if (hasFleetTrack) tabs.push("gps-percorsi");
    return tabs;
  }, [hasFleetTrack]);

  // "selezioni" è stata assorbita dalla tab Candidati (vista "Test attitudinali"):
  // i vecchi link continuano a funzionare.
  const rawTabGrezzo = searchParams.get("tab");
  const rawTab = rawTabGrezzo === "selezioni" ? "candidati" : rawTabGrezzo;
  const schedaValida = rawTab && availableTabs.includes(rawTab) ? rawTab : "regia";
  // Telefono: un indirizzo verso una scheda che qui non c'è apre «Oggi».
  const cedoliniDelPeriodo = schedaValida === "cedolini" && searchParams.has("anno") && searchParams.has("mese");
  const activeTab = isMobile && !cedoliniDelPeriodo && schedaValida !== "timbrature" && !TABS_MOBILE.includes(schedaValida) ? "regia" : schedaValida;
  const sezione = SEZIONI.find((x) => x.id === (DENTRO_PRESENZE.includes(activeTab) ? "presenze" : activeTab) || x.dentro?.some((v) => v.id === activeTab)) ?? SEZIONI[0];
  const voci = (isMobile ? TABS_MOBILE.map((id) => SEZIONI.find((x) => x.id === id)!) : SEZIONI)
    .filter((x) => x.id !== "cedolini" || vedePaghe || activeTab === "cedolini")
    .map((x) => ({ id: x.id, label: t(isMobile ? x.breve ?? x.label : x.label), icon: x.icona }));
  const dentro = isMobile ? [] : sezione.dentro ?? [];

  const handleTabChange = (value: string, parametri?: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    // Il filtro vale solo per il collegamento che lo ha portato: cambiando scheda si riparte dall'elenco normale.
    next.delete("filtro");
    next.delete("chiudi_mese");
    if (value === "regia") next.delete("tab");
    else next.set("tab", value);
    for (const [chiave, valore] of Object.entries(parametri ?? {})) next.set(chiave, valore);
    setSearchParams(next);
  };
  const rimuoviParametro = (chiave: string) => {
    const next = new URLSearchParams(searchParams);
    if (!next.has(chiave)) return;
    next.delete(chiave);
    setSearchParams(next, { replace: true });
  };
  const profiloIniziale = searchParams.get("hr_profilo");
  const giornoIniziale = searchParams.get("hr_giorno");
  const filtro = searchParams.get("filtro");

  if (isScopriPlan) return <UpgradeScopriWall type="hr_completo" inline />;

  return (
    <PaginaAzienda titolo={t("Gestione del Personale")} icona={UserRoundCheck}
      schede={{ label: t("Gestione del Personale"), voci, scelta: sezione.id, onCambia: (v) => handleTabChange(v), fitta: true }}>
      {dentro.length > 1 && (
        <AccantoPagina>
          <VisteElenco label={t(sezione.label)} valore={activeTab} onCambia={(v) => handleTabChange(v)}
            viste={dentro.map((x) => ({ id: x.id, nome: t(x.label), icona: x.icona }))} />
        </AccantoPagina>
      )}
      {(activeTab === "timbrature" || activeTab === "gps-percorsi") && <VistePresenze valore={activeTab} conGps={hasFleetTrack} />}
      <TabsContent value={sezione.id} className="mt-0 space-y-3">
        <Suspense key={activeTab} fallback={<TabFallback />}>
        {activeTab === "regia" && <TabRegiaHr onNavigate={handleTabChange} />}
        {activeTab === "organigramma" && <TabOrganigramma rivediResponsabili={filtro === "responsabili"} />}
        {activeTab === "uffici" && <TabUffici />}
        {activeTab === "profili" && <TabProfili key={filtro ?? ""} filtroIniziale={filtro} profiloIniziale={profiloIniziale}
          rimuoviProfiloIniziale={() => rimuoviParametro("hr_profilo")} />}
        {activeTab === "timbrature" && <TabTimbrature usciteAperte={filtro === "uscite"} key={`${giornoIniziale ?? ""}:${profiloIniziale ?? ""}`} giornoIniziale={giornoIniziale}
          profiloIniziale={giornoIniziale ? profiloIniziale : null} />}
        {activeTab === "presenze" && <TabPresenze conGps={hasFleetTrack} />}
        {activeTab === "richieste" && <TabRichieste richiestaIniziale={searchParams.get("hr_richiesta")}
          rimuoviRichiestaIniziale={() => rimuoviParametro("hr_richiesta")} />}
        {activeTab === "sedi" && <TabSedi />}
        {activeTab === "festivita" && <TabFestivita />}
        {activeTab === "cedolini" && <TabCedolini annoIniziale={searchParams.get("anno")} meseIniziale={searchParams.get("mese")} />}
        {activeTab === "documenti" && <TabDocumenti key={filtro ?? ""} filtroIniziale={filtro} />}
        {activeTab === "candidati" && <TabCandidati />}
        {hasFleetTrack && activeTab === "gps-percorsi" && <TabGpsPercorsi />}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}
