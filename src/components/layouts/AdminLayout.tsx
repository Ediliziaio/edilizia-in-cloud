import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useAdminSidebarBadges, getBadgeForNavItem } from "@/hooks/useAdminSidebarBadges";
import {
  ArrowLeft, LogOut, Search, Settings, Wrench, type LucideIcon,
} from "lucide-react";
// L'aspetto comune con l'area azienda: colori, schede, tabelle, menu, versione scura.
import "@/styles/area-azienda.css";
import "@/styles/telefono-azienda.css";
import "@/styles/cornice-azienda.css";
import "@/styles/area-azienda-scuro.css";
import { GruppoMenu, RiquadroProfilo } from "@/components/layouts/MenuArea";
import { LARGHEZZA_MENU, VOCE_MENU, VOCE_MENU_ATTIVA, VOCE_MENU_COMPATTA, VOCE_MENU_CONTEGGIO } from "@/components/layouts/stileMenu";
import { BarreTabelle } from "@/components/common/BarreTabelle";
import { nomeRuolo } from "@/lib/admin/userDirectory";
import { cn } from "@/lib/utils";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { useSidebarSections } from "@/hooks/useSidebarSections";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";
import { ADMIN_SETTINGS_NAV, vociImpostazioni } from "@/config/adminSettingsNav";
import {
  cercaNelMenu, eImpostazione, GRUPPI_ADMIN, GRUPPI_APERTI, madreDi, paginaDi, VOCI_ADMIN, VOCI_QUOTIDIANE, vociDelMenu, type VoceMenuAdmin,
} from "@/config/adminNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSpillo,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { NavLink } from "@/components/NavLink";
import { SchedeVoce } from "@/components/admin/SchedeVoce";
import { QuickLoginPopover } from "@/components/admin/QuickLoginPopover";
import { CompanyQuickEnterPopover } from "@/components/admin/CompanyQuickEnterPopover";
import { AdminBreadcrumb } from "@/components/admin/header/AdminBreadcrumb";
import { AdminNotificationCenter } from "@/components/admin/header/AdminNotificationCenter";
import { AdminQuickActions } from "@/components/admin/header/AdminQuickActions";
import { AdminBottomNav } from "@/components/admin/AdminBottomNav";
import { AdminFirstRunTour } from "@/components/admin/AdminFirstRunTour";
import { paginaPrimaDelleImpostazioni, useRicordaPrimaDelleImpostazioni } from "@/hooks/usePrimaDelleImpostazioni";
import { AdminMobileSettingsNav } from "@/components/admin/AdminMobileSettingsNav";
// AdminSilvioFAB sostituito con SilvioFAB mode="admin" — stesso UX della
// chat aziendale (audio recording, attachments, markdown, model selector,
// action proposals) ma scoped al backend superadmin (silvio-admin-chat).
import { SilvioFAB } from "@/components/silvio/SilvioFAB";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { matchesAdminSearch } from "@/lib/admin/navigationSearch";

/** Numero accanto a una voce: rosso se c'è un'urgenza, arancio se c'è da guardare, blu negli altri casi. */
function Conteggio({ badge, title }: { badge: ReturnType<typeof getBadgeForNavItem>; title?: string }) {
  if (!badge || badge.count == null || badge.count <= 0) return null;
  return (
    <span
      title={title}
      className={cn(
        "ml-auto inline-flex shrink-0 items-center", VOCE_MENU_CONTEGGIO,
        badge.variant === "destructive"
          ? "bg-destructive text-destructive-foreground"
          : badge.variant === "warning"
            ? "bg-orange-500 text-white dark:bg-orange-600"
            : "bg-sidebar-primary/15 text-sidebar-primary",
      )}
    >
      {badge.count > 99 ? "99+" : badge.count}
    </span>
  );
}

/** Una voce del menu, uguale a quelle dell'area azienda. */
function VoceMenu({ to, icona: Icona, titolo, dove, descrizione, accesa, badge, titoloBadge }: {
  to: string;
  icona: LucideIcon;
  titolo: string;
  /** Nei risultati della ricerca: la sezione in cui sta la voce. */
  dove?: string;
  descrizione?: string;
  accesa: boolean;
  badge?: ReturnType<typeof getBadgeForNavItem>;
  titoloBadge?: string;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild className={VOCE_MENU_COMPATTA}>
        <NavLink to={to} title={descrizione} accesa={accesa} className={VOCE_MENU} activeClassName={VOCE_MENU_ATTIVA}>
          <Icona />
          <span className="min-w-0 truncate">{titolo}</span>
          {dove && <span className="ml-auto min-w-0 max-w-[45%] shrink-0 truncate text-[11px] font-normal text-muted-foreground">{dove}</span>}
          <Conteggio badge={badge ?? null} title={titoloBadge} />
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** In fondo al menu: chi sei, le impostazioni e l'uscita. */
function ProfiloAdmin({ impostazioni }: { impostazioni?: boolean }) {
  const t = useT();
  const { signOut, profile, role } = useAuth();
  return <RiquadroProfilo
    nome={[profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "Superadmin"} ruolo={role ? nomeRuolo(role) : ""}
    iniziali={`${profile?.first_name?.[0] ?? ""}${profile?.last_name?.[0] ?? ""}`} foto={profile?.avatar_url}
    azioni={[...(impostazioni ? [{ nome: t("Impostazioni"), icona: Settings, a: "/admin/impostazioni" }] : []), { nome: t("Esci"), icona: LogOut, onClick: () => void signOut() }]} />;
}

/** Da tablet il menu sta sopra la pagina: scelta una voce si richiude. */
function useChiudiPannello() {
  const { setOpenMobile } = useSidebar();
  const { pathname } = useLocation();
  useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);
}

const MARCHIO = "relative overflow-hidden border-b border-sidebar-border bg-sidebar-accent/40 px-3 py-3";

function Marchio() {
  return (
    <>
      <Link to="/admin" className="flex h-8 shrink-0 items-center px-1">
        <img src={ediliziaLogo} alt="EdiliziaInCloud" className="menu-logo h-8 max-w-none" />
      </Link>
      <SidebarSpillo className="absolute right-2 top-3.5" />
    </>
  );
}

function AdminSettingsSidebar() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { permissions } = useSuperAdminPermissions();
  const [search, setSearch] = useState("");
  useChiudiPannello();

  const canAccess = (item: { permission?: string }): boolean => {
    if (!item.permission) return true;
    const val = permissions?.[item.permission as keyof Omit<typeof permissions, 'allowed_company_ids'>];
    return val === true;
  };

  const filteredNav = ADMIN_SETTINGS_NAV
    .map((group) => ({
      ...group,
      items: vociImpostazioni(group.items, canAccess).filter((voce) =>
        voce.pagine.some((p) => matchesAdminSearch(search, voce.voce, p.label, p.description, p.parole, group.group))),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <Sidebar className="border-r" pagina={pathname}>
      <div className={MARCHIO}><Marchio /></div>
      <SidebarContent>
        <div className="settings-sidebar">
          <div className="px-3 pt-3">
            <Button
              variant="ghost"
              size="sm"
              className="mb-1.5 h-7 w-full justify-start gap-2 px-3 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => navigate(paginaPrimaDelleImpostazioni())}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="menu-sfuma">{t("Torna indietro")}</span>
            </Button>
            <div className="menu-piega"><div><h2 className="menu-sfuma mb-2 px-2 text-base font-semibold">{t("Impostazioni")}</h2></div></div>
            <div className="relative mb-2">
              <Search aria-hidden="true" className="pointer-events-none absolute left-[13px] top-[9px] h-3.5 w-3.5 text-muted-foreground" />
              <Input
                aria-label="Cerca impostazioni"
                placeholder={t("Cerca impostazioni...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 border-0 bg-muted/40 pl-8 text-xs focus-visible:ring-1"
              />
            </div>
          </div>
          {filteredNav.length === 0 ? (
            <p className="menu-sfuma px-6 py-8 text-center text-sm text-muted-foreground">{t("Nessun risultato per \"{search}\"", { search: String(search ?? "") })}</p>
          ) : (
            filteredNav.map((group) => (
              <SidebarGroup key={group.group} className="px-3">
                <SidebarGroupLabel>{group.group}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items.map((item) => (
                      <VoceMenu key={item.id} to={item.url} icona={item.icon} titolo={t(item.voce ?? item.label)} descrizione={t(item.spiega ?? item.description)}
                        accesa={item.pagine.some((p) => p.url === pathname)} />
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))
          )}
        </div>
        <ProfiloAdmin />
      </SidebarContent>
    </Sidebar>
  );
}

/** Ogni pagina col gruppo della sua voce: aprendola, il gruppo giusto si apre da solo. */
const PAGINE_PER_GRUPPO = VOCI_ADMIN.map((v) => ({ url: v.url.split("?")[0], subcategory: madreDi(v).subcategory }));

function AdminMainSidebar() {
  const t = useT();
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const { permissions } = useSuperAdminPermissions();
  const { data: sidebarBadges } = useAdminSidebarBadges();
  const { setOpenMobile } = useSidebar();
  const cerca = useRef<HTMLInputElement>(null);
  const [navSearch, setNavSearch] = useState("");
  const { toggle, isOpen } = useSidebarSections({ navItems: PAGINE_PER_GRUPPO, storageKey: "admin_sidebar_sections_state", defaultState: GRUPPI_APERTI });
  useChiudiPannello();

  // ⌘K porta alla ricerca del menu, come nell'area azienda. Il giro di benvenuto lo prometteva già.
  useEffect(() => {
    const tasto = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      setOpenMobile(true);
      requestAnimationFrame(() => { cerca.current?.focus(); cerca.current?.select(); });
    };
    window.addEventListener("keydown", tasto);
    return () => window.removeEventListener("keydown", tasto);
  }, [setOpenMobile]);

  const quotidiane = vociDelMenu(VOCI_QUOTIDIANE, permissions);
  const voci = vociDelMenu(VOCI_ADMIN, permissions);
  const cercando = !!navSearch.trim();
  const trovate = cercando ? cercaNelMenu(navSearch, permissions, t) : [];

  // Si accende la voce che raccoglie la pagina aperta, anche quando la pagina è una sua scheda o un dettaglio.
  const pagina = paginaDi(pathname, search);
  const aperta = pagina && madreDi(pagina).title;
  // Il numero accanto alla voce è la somma di quelli delle sue pagine.
  const badgeDi = (v: VoceMenuAdmin) => {
    const suoi = v.pagine.map((p) => getBadgeForNavItem(p.url, sidebarBadges)).filter(Boolean);
    return suoi.length ? { ...suoi[0], count: suoi.reduce((somma, b) => somma + (b.count ?? 0), 0) } : null;
  };
  const suggerimento = (url: string) => url === "/admin/attivita" && sidebarBadges
    ? `${sidebarBadges.openTasks} task aperti${sidebarBadges.overdueTasks ? ` · ${sidebarBadges.overdueTasks} in ritardo` : ""}${sidebarBadges.dueTodayTasks ? ` · ${sidebarBadges.dueTodayTasks} oggi` : ""}`
    : undefined;
  const voce = (item: VoceMenuAdmin) => (
    <VoceMenu key={item.title} to={item.url} icona={item.icon} titolo={t(item.title)} descrizione={item.spiega && t(item.spiega)}
      accesa={item.title === aperta} badge={badgeDi(item)} titoloBadge={suggerimento(item.url)} />
  );

  /* Un gruppo con sotto una sola voce è rumore: la voce appare diretta, senza gruppo. */
  const gruppi = GRUPPI_ADMIN.map((sub) => {
    const items = voci.filter((i) => i.subcategory === sub.id);
    if (items.length === 0) return null;
    if (items.length === 1) {
      return (
        <SidebarGroup key={sub.id} className="mx-1.5 w-auto px-1.5 py-0">
          <SidebarMenu>{voce(items[0])}</SidebarMenu>
        </SidebarGroup>
      );
    }
    return (
      <GruppoMenu
        key={sub.id}
        nome={t(sub.label)}
        icona={sub.icon}
        badge={isOpen(sub.id) ? undefined : items.reduce((somma, i) => somma + (badgeDi(i)?.count ?? 0), 0)}
        aperto={isOpen(sub.id)}
        accesa={items.some((i) => i.title === aperta)}
        onToggle={() => toggle(sub.id)}
      >
        {items.map(voce)}
      </GruppoMenu>
    );
  });

  return (
    <Sidebar className="border-r" pagina={pathname}>
      <div className={cn(MARCHIO, "space-y-2")}>
        <div className="flex items-center justify-between">
          <Marchio />
          {sidebarBadges?.maintenanceActive && (
            <Link to="/admin/impostazioni/piattaforma" className="menu-sfuma mr-8 inline-flex items-center gap-1 rounded-full bg-orange-500/15 px-2 py-0.5 text-[11px] font-semibold text-orange-700 dark:text-orange-300" title={t("Manutenzione attiva")}>
              <Wrench className="h-3 w-3" aria-hidden="true" />{t("Manutenzione")}
            </Link>
          )}
        </div>
        <CompanyQuickEnterPopover placement="sidebar" />
        <div className="relative">
          <Search aria-hidden="true" className="absolute left-[13px] top-[9px] h-3.5 w-3.5 text-muted-foreground" />
          <Input
            ref={cerca} type="search" aria-label="Cerca nel menu superadmin" placeholder="Cerca una pagina…" title="⌘K" value={navSearch}
            onChange={(e) => setNavSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape" && navSearch) { e.preventDefault(); setNavSearch(""); }
              if (e.key === "Enter" && trovate[0]) { navigate(trovate[0].url); setNavSearch(""); setOpenMobile(false); }
            }}
            className="h-8 bg-card pl-8 text-xs"
          />
        </div>
      </div>
      <SidebarContent className="flex flex-col" onClick={(event) => { if (event.target instanceof Element && event.target.closest("a[href]")) setNavSearch(""); }}>
        {cercando ? (
          <SidebarGroup className="mx-1.5 w-auto px-1.5 pb-2 pt-2">
            <p role="status" className="menu-sfuma px-3 pb-1 text-xs text-muted-foreground">
              {trovate.length === 0 ? "Nessuna pagina trovata" : trovate.length === 1 ? "1 pagina trovata" : `${trovate.length} pagine trovate`}
            </p>
            <SidebarMenu>
              {trovate.map((v) => <VoceMenu key={v.url} to={v.url} icona={v.icon} titolo={t(v.title)} dove={v.dove && t(v.dove)} accesa={v.url === pathname + search} />)}
            </SidebarMenu>
          </SidebarGroup>
        ) : (
          <>
            {/* Le voci di tutti i giorni, sempre in cima. */}
            {quotidiane.length > 0 && (
              <>
                <SidebarGroup className="mx-1.5 w-auto px-1.5 pb-0 pt-2">
                  <SidebarGroupContent><SidebarMenu>{quotidiane.map(voce)}</SidebarMenu></SidebarGroupContent>
                </SidebarGroup>
                <div className="mx-4 border-t border-sidebar-border/60" />
              </>
            )}
            {gruppi}
          </>
        )}

        <ProfiloAdmin impostazioni />
      </SidebarContent>
    </Sidebar>
  );
}

/** Pagine che riempiono lo schermo e scorrono al loro interno (chat, posta, scheda contatto, editor del preventivo):
 *  lì l'altezza resta quella dello schermo. Tutte le altre scorrono con la finestra, come nell'area azienda. */
const A_TUTTO_SCHERMO = /^\/admin\/(chat|email)\/?$/;
const ALTEZZA_BLOCCATA = /^\/admin\/marketing\/(contatti\/[^/]+|preventivi\/(nuovo|[^/]+\/modifica))\/?$/;

export function AdminLayout() {
  const t = useT();
  const location = useLocation();
  const isMobile = useIsMobile();
  const { role, user } = useAuth();
  // Call center di piattaforma: vede solo il CRM. Niente scorciatoie di amministrazione, accesso come altri
  // utenti, notifiche di piattaforma né l'assistente con i dati di tutte le aziende.
  const soloCrm = role === "platform_callcenter";
  const soloSuperAdmin = role === "super_admin";
  const isSettingsRoute = eImpostazione(location.pathname);
  useRicordaPrimaDelleImpostazioni();
  const schermoIntero = A_TUTTO_SCHERMO.test(location.pathname);
  const altezzaBloccata = schermoIntero || ALTEZZA_BLOCCATA.test(location.pathname);

  // Lo stesso aspetto dell'area azienda (styles/area-azienda.css). Sul body: vale anche per finestre e menu.
  useLayoutEffect(() => {
    document.body.classList.add("eic-azienda");
    return () => document.body.classList.remove("eic-azienda");
  }, []);

  // Mobile: no sidebar at all — bottom nav replaces it
  if (isMobile) {
    return (
      <div className="relative h-[calc(100dvh-env(safe-area-inset-top))] overflow-hidden flex flex-col w-full">
        {/* Altezza viewport bloccata + overflow-hidden → lo scroll avviene nel
            <main> (overflow-y-auto), affidabile su Capacitor/iOS. Prima era
            min-h-screen (scroll di documento) come il campo: su nativo non
            scrollava. Ramo solo-mobile (isMobile) → niente override md:.
            relative: àncora la bottom nav flottante (absolute) come in azienda. */}
        {/* Mobile header — clean, native-style */}
        <header data-app-header className="sticky top-0 z-40 flex h-14 items-center gap-1.5 border-b bg-background px-2">
          <div className="flex-1 min-w-0">
            <AdminBreadcrumb />
          </div>
          <div className="flex items-center gap-0.5 shrink-0">
            {!soloCrm && <AdminNotificationCenter />}
            <CompanyQuickEnterPopover />
            {soloSuperAdmin && <QuickLoginPopover />}
          </div>
        </header>

        {/* Settings sub-navigation on mobile */}
        {isSettingsRoute && <AdminMobileSettingsNav />}

        <main id="main-content" aria-label={t("Contenuto principale")} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 pb-[calc(7rem+env(safe-area-inset-bottom))] bg-muted/30">
          <BarreTabelle />
          <ErrorBoundary title={t("Errore nel caricamento della pagina")} resetKey={location.pathname}>
            <SchedeVoce />
            <Outlet />
          </ErrorBoundary>
        </main>

        <AdminBottomNav />
      </div>
    );
  }

  // Da tablet in su: menu a sinistra e pagina che scorre con la finestra, come nell'area azienda (CompanyLayout spiega
  // perché `overflow-x: clip` e non `hidden`: gli elementi «sticky» restano agganciati). Sui tablet, anche in
  // orizzontale, il menu si apre sopra il contenuto.
  return (
    <SidebarProvider pannelloSotto={1280} aScomparsa chi={user?.id} style={LARGHEZZA_MENU}>
      <div className={cn("flex min-h-screen w-full", altezzaBloccata ? "h-dvh overflow-hidden" : "h-auto overflow-x-clip")}>
        {isSettingsRoute ? <AdminSettingsSidebar /> : <AdminMainSidebar />}
        <div className={cn("relative flex min-w-0 flex-1 flex-col", altezzaBloccata ? "min-h-0 overflow-hidden" : "overflow-x-clip")}>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-[9999] focus:rounded focus:border focus:bg-background focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-foreground focus:shadow-md"
          >
            {t("Vai al contenuto principale")}
          </a>
          <header data-app-header className="flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 xl:gap-3">
            <SidebarTrigger />
            <AdminBreadcrumb />
            <div className="ml-auto flex shrink-0 items-center gap-2">
              {!soloCrm && <AdminQuickActions />}
              {!soloCrm && <AdminNotificationCenter />}
              {isSettingsRoute && <CompanyQuickEnterPopover />}
              {soloSuperAdmin && <QuickLoginPopover />}
            </div>
          </header>
          <main
            id="main-content"
            aria-label={t("Contenuto principale")}
            className={cn(
              "flex-1 bg-muted/30",
              altezzaBloccata ? "min-h-0 overflow-y-auto overflow-x-hidden" : "overflow-x-clip",
              schermoIntero ? "p-0" : "p-4 pt-2 xl:p-6 xl:pt-2",
            )}
          >
            <BarreTabelle />
            <ErrorBoundary title={t("Errore nel caricamento della pagina")} resetKey={location.pathname}>
              <SchedeVoce />
              <Outlet />
            </ErrorBoundary>
          </main>
        </div>
        {!soloCrm && <SilvioFAB mode="admin" hidden={location.pathname === "/admin/chat"} />}
        <AdminFirstRunTour />
      </div>
    </SidebarProvider>
  );
}
