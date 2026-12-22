import { lazy, Suspense, useMemo } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Users, Clock, CalendarDays, FileText, MapPin, CalendarCheck, Network, Receipt, Navigation, FolderOpen, LayoutDashboard, UserRoundSearch, Building2, ChevronDown } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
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
const RegistroOreGiornaliere = lazy(() => import("@/components/personale/DailyHoursPanel").then(m => ({ default: m.DailyHoursPanel })));
const TabRichieste = lazy(() => import("./tabs/TabRichieste").then(m => ({ default: m.TabRichieste })));
const TabSedi = lazy(() => import("./tabs/TabSedi").then(m => ({ default: m.TabSedi })));
const TabFestivita = lazy(() => import("./tabs/TabFestivita").then(m => ({ default: m.TabFestivita })));
const TabProfili = lazy(() => import("./tabs/TabProfili").then(m => ({ default: m.TabProfili })));
const TabCedolini = lazy(() => import("./tabs/TabCedolini").then(m => ({ default: m.TabCedolini })));
const TabGpsPercorsi = lazy(() => import("./tabs/TabGpsPercorsi").then(m => ({ default: m.TabGpsPercorsi })));
const TabDocumenti = lazy(() => import("./tabs/TabDocumenti").then(m => ({ default: m.TabDocumenti })));
const TabCandidati = lazy(() => import("./tabs/TabCandidati").then(m => ({ default: m.TabCandidati })));
import { useFleetTrackAccess } from "@/hooks/useFleetTrackAccess";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useIsMobile } from "@/hooks/use-mobile";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Mobile: tre schede su tredici (chi c'è oggi, richieste da approvare, persone);
// il resto dell'HR resta al computer.
const TABS_MOBILE = ["timbrature", "richieste", "profili"];

/**
 * Da tablet le schede sono tredici e non stavano nella riga (scorreva di lato,
 * «Documenti» tagliata già a 1440). In riga restano Regia, Profili,
 * Timbrature, Presenze e Richieste; Organigramma e Documenti da 1280,
 * Cedolini e Candidati da 1536; il resto va in «Altro». "menu" = sempre lì.
 */
type VisScheda = "sempre" | "xl" | "2xl" | "menu";
const SCHEDE_ALTRO: { tab: string; label: string; icon: typeof Users; vis: VisScheda }[] = [
  { tab: "organigramma", label: "Organigramma", icon: Network, vis: "xl" },
  { tab: "uffici", label: "Uffici", icon: Building2, vis: "menu" },
  { tab: "sedi", label: "Sedi", icon: MapPin, vis: "menu" },
  { tab: "festivita", label: "Festività", icon: CalendarCheck, vis: "menu" },
  { tab: "cedolini", label: "Cedolini", icon: Receipt, vis: "2xl" },
  { tab: "documenti", label: "Documenti", icon: FolderOpen, vis: "xl" },
  { tab: "candidati", label: "Candidati", icon: UserRoundSearch, vis: "2xl" },
  { tab: "gps-percorsi", label: "GPS Percorsi", icon: Navigation, vis: "menu" },
];
// Linguetta in riga (da 640): nascosta finché la scheda sta in «Altro».
const IN_RIGA: Record<VisScheda, string> = { sempre: "", xl: "sm:hidden xl:inline-flex", "2xl": "sm:hidden 2xl:inline-flex", menu: "sm:hidden" };
// Voce di «Altro»: visibile finché la linguetta non è in riga.
const IN_MENU: Record<VisScheda, string> = { sempre: "hidden", xl: "xl:hidden", "2xl": "2xl:hidden", menu: "" };

function TabFallback() {
  return (
    <div className="space-y-3 py-2">
      <Skeleton className="h-9 w-2/3 max-w-xs" />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-20 w-full rounded-xl" />
        ))}
      </div>
      <Skeleton className="h-56 w-full rounded-xl" />
    </div>
  );
}

export default function PersonalePage() {
  const companyId = useEffectiveCompanyId();
  return <PersonaleContent key={companyId || "no-company"} />;
}

function PersonaleContent() {
  const t = useT();
  const hasFleetTrack = useFleetTrackAccess();
  const { isScopriPlan } = useSubscriptionLimits();
  const isMobile = useIsMobile();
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
  // Su mobile la tab di default è "timbrature" (operativa) invece di "regia"
  // (cruscotto HR-vetrina con 5 query e KPI): si atterra sull'azione utile.
  const defaultTab = isMobile ? "timbrature" : "regia";
  const schedaValida = rawTab && availableTabs.includes(rawTab) ? rawTab : defaultTab;
  // Mobile: un indirizzo verso una scheda che qui non c'è apre le timbrature.
  const cedoliniDelPeriodo = schedaValida === "cedolini" && searchParams.has("anno") && searchParams.has("mese");
  const vistaPresenze = searchParams.get("vista_presenze");
  const presenzeDelPeriodo = schedaValida === "presenze" && ["mensile", "cantieri", "hr"].includes(vistaPresenze ?? "");
  const activeTab = isMobile && !cedoliniDelPeriodo && !presenzeDelPeriodo && !TABS_MOBILE.includes(schedaValida) ? "timbrature" : schedaValida;
  // Classi della linguetta: su telefono solo le tre schede, affiancate e senza icona.
  const trigger = (tab: string) => cn(
    "gap-1.5 shrink-0 data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700",
    TABS_MOBILE.includes(tab) ? "tap-compact max-sm:h-8 max-sm:text-xs" : "max-sm:hidden",
  );

  const inRiga = (tab: string) => IN_RIGA[SCHEDE_ALTRO.find((x) => x.tab === tab)?.vis ?? "sempre"];
  const schedaAltro = SCHEDE_ALTRO.find((x) => x.tab === activeTab);
  const fasciaAltro: VisScheda = schedaAltro?.vis ?? "sempre";

  const handleTabChange = (value: string, parametri?: Record<string, string>) => {
    const next = new URLSearchParams(searchParams);
    // Il filtro vale solo per il collegamento che lo ha portato: cambiando scheda si riparte dall'elenco normale.
    next.delete("filtro");
    next.delete("chiudi_mese");
    if (value === "regia") next.delete("tab");
    else next.set("tab", value);
    if (value === "presenze" && isMobile && !presenzeDelPeriodo) next.set("vista_presenze", "mensile");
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
    <div className="space-y-6 max-sm:space-y-3">
      {/* Solo il titolo, come sul telefono e nelle altre pagine: da tablet
          c'erano riquadro, icona e sottotitolo che ripeteva le linguette. */}
      <div>
        <div className="flex items-start gap-3">
          <div>
            <h1 className="text-xl font-bold leading-tight tracking-tight text-slate-950 max-sm:text-lg max-sm:leading-6">{t("Gestione del Personale")}</h1>
          </div>
        </div>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => handleTabChange(v)} className="w-full">
        <TabsList className="flex flex-nowrap h-auto gap-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm w-full justify-start overflow-x-auto scrollbar-none max-sm:grid max-sm:grid-cols-3 max-sm:rounded-lg max-sm:p-1 max-sm:shadow-none max-sm:[&_svg]:hidden">
          <TabsTrigger value="regia" className={trigger("regia")}>
            <LayoutDashboard className="h-4 w-4" /> {t("Regia HR")}
          </TabsTrigger>
          <TabsTrigger value="organigramma" className={cn(trigger("organigramma"), inRiga("organigramma"))}>
            <Network className="h-4 w-4" /> {t("Organigramma")}
          </TabsTrigger>
          <TabsTrigger value="uffici" className={cn(trigger("uffici"), inRiga("uffici"))}>
            <Building2 className="h-4 w-4" /> {t("Uffici")}
          </TabsTrigger>
          <TabsTrigger value="profili" className={cn(trigger("profili"), "max-sm:order-3")}>
            <Users className="h-4 w-4" /> <span className="max-sm:hidden">{t("Profili")}</span><span className="sm:hidden">{t("Persone")}</span>
          </TabsTrigger>
          <TabsTrigger value="timbrature" className={cn(trigger("timbrature"), "max-sm:order-1")}>
            <Clock className="h-4 w-4" /> <span className="max-sm:hidden">{t("Timbrature")}</span><span className="sm:hidden">{t("Oggi")}</span>
          </TabsTrigger>
          <TabsTrigger value="presenze" className={trigger("presenze")}>
            <CalendarDays className="h-4 w-4" /> {t("Presenze")}
          </TabsTrigger>
          <TabsTrigger value="richieste" className={cn(trigger("richieste"), "max-sm:order-2")}>
            <FileText className="h-4 w-4" /> {t("Richieste")}
          </TabsTrigger>
          <TabsTrigger value="sedi" className={cn(trigger("sedi"), inRiga("sedi"))}>
            <MapPin className="h-4 w-4" /> {t("Sedi")}
          </TabsTrigger>
          <TabsTrigger value="festivita" className={cn(trigger("festivita"), inRiga("festivita"))}>
            <CalendarCheck className="h-4 w-4" /> {t("Festività")}
          </TabsTrigger>
          <TabsTrigger value="cedolini" className={cn(trigger("cedolini"), inRiga("cedolini"))}>
            <Receipt className="h-4 w-4" /> {t("Cedolini")}
          </TabsTrigger>
          <TabsTrigger value="documenti" className={cn(trigger("documenti"), inRiga("documenti"))}>
            <FolderOpen className="h-4 w-4" /> {t("Documenti")}
          </TabsTrigger>
          <TabsTrigger value="candidati" className={cn(trigger("candidati"), inRiga("candidati"))}>
            <UserRoundSearch className="h-4 w-4" /> {t("Candidati")}
          </TabsTrigger>
          {hasFleetTrack && (
            <TabsTrigger value="gps-percorsi" className={cn(trigger("gps-percorsi"), inRiga("gps-percorsi"))}>
              <Navigation className="h-4 w-4" /> {t("GPS Percorsi")}
            </TabsTrigger>
          )}
          {/* «Altro»: prende il nome della scheda aperta quando è una delle sue. */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:hidden",
                  fasciaAltro === "menu" && "bg-orange-50 text-orange-700",
                  fasciaAltro === "xl" && "max-xl:bg-orange-50 max-xl:text-orange-700",
                  fasciaAltro === "2xl" && "max-2xl:bg-orange-50 max-2xl:text-orange-700",
                )}
              >
                {fasciaAltro === "menu" ? t(schedaAltro?.label ?? "")
                  : fasciaAltro === "xl" ? (<><span className="xl:hidden">{t(schedaAltro?.label ?? "")}</span><span className="hidden xl:inline">{t("Altro")}</span></>)
                  : fasciaAltro === "2xl" ? (<><span className="2xl:hidden">{t(schedaAltro?.label ?? "")}</span><span className="hidden 2xl:inline">{t("Altro")}</span></>)
                  : t("Altro")}
                <ChevronDown className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[200px]">
              {SCHEDE_ALTRO.filter((x) => x.tab !== "gps-percorsi" || hasFleetTrack).map((x) => (
                <DropdownMenuItem
                  key={x.tab}
                  className={cn("gap-2", IN_MENU[x.vis], x.tab === activeTab && "font-semibold")}
                  onSelect={() => handleTabChange(x.tab)}
                >
                  <x.icon className="h-4 w-4" />
                  {t(x.label)}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </TabsList>

        <TabsContent value="regia"><Suspense fallback={<TabFallback />}><TabRegiaHr onNavigate={handleTabChange} /></Suspense></TabsContent>
        <TabsContent value="organigramma"><Suspense fallback={<TabFallback />}><TabOrganigramma rivediResponsabili={filtro === "responsabili"} /></Suspense></TabsContent>
        <TabsContent value="uffici"><Suspense fallback={<TabFallback />}><TabUffici /></Suspense></TabsContent>
        <TabsContent value="profili"><Suspense fallback={<TabFallback />}><TabProfili key={filtro ?? ""} filtroIniziale={filtro} profiloIniziale={profiloIniziale}
          rimuoviProfiloIniziale={() => rimuoviParametro("hr_profilo")} /></Suspense></TabsContent>
        <TabsContent value="timbrature"><Suspense fallback={<TabFallback />}>
          <div className="space-y-4">
            {/* Sul telefono prima chi manca oggi, poi il registro delle ore: è lungo e lo spingeva in fondo. */}
            <TabTimbrature usciteAperte={filtro === "uscite"} key={`${giornoIniziale ?? ""}:${profiloIniziale ?? ""}`} giornoIniziale={giornoIniziale}
              profiloIniziale={giornoIniziale ? profiloIniziale : null} />
            {isMobile && <RegistroOreGiornaliere />}
            {isMobile && <button type="button" className="min-h-11 rounded-md border bg-white px-3 text-sm font-medium hover:bg-slate-50"
              onClick={() => handleTabChange("presenze")}>{t("Apri prospetto mensile")}</button>}
          </div>
        </Suspense></TabsContent>
        <TabsContent value="presenze"><Suspense fallback={<TabFallback />}><TabPresenze /></Suspense></TabsContent>
        <TabsContent value="richieste"><Suspense fallback={<TabFallback />}><TabRichieste richiestaIniziale={searchParams.get("hr_richiesta")}
          rimuoviRichiestaIniziale={() => rimuoviParametro("hr_richiesta")} /></Suspense></TabsContent>
        <TabsContent value="sedi"><Suspense fallback={<TabFallback />}><TabSedi /></Suspense></TabsContent>
        <TabsContent value="festivita"><Suspense fallback={<TabFallback />}><TabFestivita /></Suspense></TabsContent>
        <TabsContent value="cedolini"><Suspense fallback={<TabFallback />}><TabCedolini annoIniziale={searchParams.get("anno")} meseIniziale={searchParams.get("mese")} /></Suspense></TabsContent>
        <TabsContent value="documenti"><Suspense fallback={<TabFallback />}><TabDocumenti key={filtro ?? ""} filtroIniziale={filtro} /></Suspense></TabsContent>
        <TabsContent value="candidati"><Suspense fallback={<TabFallback />}><TabCandidati /></Suspense></TabsContent>
        {hasFleetTrack && (
          <TabsContent value="gps-percorsi"><Suspense fallback={<TabFallback />}><TabGpsPercorsi /></Suspense></TabsContent>
        )}
      </Tabs>
    </div>
  );
}
