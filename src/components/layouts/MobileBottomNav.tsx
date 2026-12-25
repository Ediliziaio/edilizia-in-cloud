/**
 * Bottom navigation mobile per l'area azienda.
 * Renderizzata tramite Portal nel body per garantire position:fixed funzionante.
 *
 * Le 2 tab dinamiche cambiano in base alla sezione corrente:
 *   - Marketing (/azienda/marketing/*) → Opportunità + Calendario
 *   - Gestione (/azienda, /azienda/ordini, ecc.) → Commesse + secondo item per permessi
 *   - Cruscotto (/azienda/cruscotto/*) → rilevamento profilo automatico
 *
 * Chat e App sono sempre presenti.
 */
import { accountingHome } from "@/lib/companyManagementMode";
import { actionDestinationAccess, actionDestinationUrl } from "@/lib/authorization/navigationAccess";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";

/** Feedback aptico leggero al cambio tab (solo app nativa, fire-and-forget). */
function tabHaptic() {
  if (!Capacitor.isNativePlatform()) return;
  Haptics.impact({ style: ImpactStyle.Light }).catch(() => { /* no-op */ });
}
import {
  LayoutDashboard,
  ClipboardList,
  Users,
  LayoutGrid,
  CalendarClock,
  FileDown,
  FileText,
  Target,
  CalendarDays,
  Euro,
  NotebookPen,
  Package,
  Sparkles,
  Mail,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useNotifications } from "@/hooks/useNotifications";
import { usePermissions } from "@/hooks/usePermissions";
import type { Permissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSidebar } from "@/components/ui/sidebar";
import { MobileAppGrid } from "@/components/layouts/MobileAppGrid";
import { useAuth } from "@/contexts/AuthContext";
import { getSmartCruscottoPath } from "@/lib/dashboardRouting";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/* ── Tipi ──────────────────────────────────────────────── */
interface BottomNavItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  href: string;
  exact?: boolean;
  permissionKey?: keyof Permissions;
}

/* ── Item sets per sezione ─────────────────────────────── */

/** Marketing & Vendite */
const MARKETING_ITEMS: BottomNavItem[] = [
  { label: "Opportunità", icon: Target, href: "/azienda/marketing/opportunita", permissionKey: "canViewMarketingOpportunities" },
  { label: "Calendario", icon: CalendarDays, href: "/azienda/calendario?tipo=commerciali", permissionKey: "canViewMarketingAppointments" },
];

/** Gestione operativa — ordine di priorità, prende i primi 2 accessibili */
const GESTIONE_ITEMS: BottomNavItem[] = [
  { label: "Commesse", icon: ClipboardList, href: "/azienda/ordini", permissionKey: "canViewOrders" },
  // Email prima di Magazzino (richiesta utente 2026-06): la posta è l'azione
  // mobile più frequente; il Magazzino resta raggiungibile dall'App grid.
  { label: "Email", icon: Mail, href: "/azienda/email", permissionKey: "canViewMarketingEmail" },
  { label: "Magazzino", icon: Package, href: "/azienda/magazzino", permissionKey: "canViewWarehouse" },
  { label: "Finanza", icon: Euro, href: "/azienda/documenti", permissionKey: "canViewBilling" },
  // Niente doppione "Cantieri": puntava allo STESSO url di "Commesse" e la
  // stessa pagina appariva con due nomi diversi. La commessa E' il cantiere.
  // Dal 30/11/2026 niente nemmeno "Giornale": è una pillola dentro Commesse → Rapportini,
  // e una scorciatoia a parte riportava alla pagina doppia.
  { label: "Clienti", icon: Users, href: "/azienda/clienti", permissionKey: "canViewCustomers" },
];

/** Cruscotto — profilo rilevato automaticamente */
const CRUSCOTTO_COMMERCIAL: BottomNavItem[] = [
  { label: "Opportunità", icon: Target, href: "/azienda/marketing/opportunita", permissionKey: "canViewMarketingOpportunities" },
  { label: "Calendario", icon: CalendarDays, href: "/azienda/calendario?tipo=commerciali", permissionKey: "canViewMarketingAppointments" },
];

const CRUSCOTTO_OFFICE: BottomNavItem[] = [
  { label: "Commesse", icon: ClipboardList, href: "/azienda/ordini", permissionKey: "canViewOrders" },
  { label: "Finanza", icon: Euro, href: "/azienda/documenti", permissionKey: "canViewBilling" },
];

const CRUSCOTTO_OPERATIONS: BottomNavItem[] = [
  // Stesso nome ovunque: chiamarla "Cantieri" qui e "Commesse" altrove faceva
  // sembrare che fossero due sezioni diverse.
  { label: "Commesse", icon: ClipboardList, href: "/azienda/ordini", permissionKey: "canViewOrders" },
  { label: "Clienti", icon: Users, href: "/azienda/clienti", permissionKey: "canViewCustomers" },
];

const CRUSCOTTO_GENERIC: BottomNavItem[] = [
  { label: "Commesse", icon: ClipboardList, href: "/azienda/ordini", permissionKey: "canViewOrders" },
  { label: "Clienti", icon: Users, href: "/azienda/clienti", permissionKey: "canViewCustomers" },
];

/* ── Helpers ───────────────────────────────────────────── */

type NavSection = "marketing" | "gestione" | "cruscotto";

function detectSection(pathname: string, search = ""): NavSection {
  if (pathname.startsWith("/azienda/marketing")) return "marketing";
  // Il calendario unico, scheda «Commerciali»: resta la barra del commerciale.
  if (pathname.startsWith("/azienda/calendario") && new URLSearchParams(search).get("tipo") === "commerciali") return "marketing";
  if (pathname.startsWith("/azienda/cruscotto")) return "cruscotto";
  return "gestione";
}

function detectCruscottoProfile(p: Permissions): BottomNavItem[] {
  if (p.canViewMarketingOpportunities || p.canViewMarketingAppointments) return CRUSCOTTO_COMMERCIAL;
  if (p.canViewBilling || p.canViewPrimaNota || p.canViewTesoreria) return CRUSCOTTO_OFFICE;
  if (p.canViewGiornaleLavori || p.canViewInterventi) return CRUSCOTTO_OPERATIONS;
  return CRUSCOTTO_GENERIC;
}

function filterAccessible(items: BottomNavItem[], permissions: Permissions, max: number): BottomNavItem[] {
  const filtered = items.filter((item) => {
    const actionAccess = actionDestinationAccess(item.href, permissions);
    if (actionAccess !== undefined) return permissions.isAdmin || actionAccess;
    if (!item.permissionKey) return true;
    return permissions.isAdmin || permissions[item.permissionKey] === true;
  }).map(item => ({ ...item, href: actionDestinationUrl(item.href, permissions) }));
  // Evita duplicati di href
  const seen = new Set<string>();
  const unique: BottomNavItem[] = [];
  for (const item of filtered) {
    if (!seen.has(item.href)) {
      seen.add(item.href);
      unique.push(item);
    }
    if (unique.length >= max) break;
  }
  return unique;
}

function appendSearchToAziendaUrl(url: string, search: string) {
  if (!search || !url.startsWith("/azienda")) return url;
  const normalizedSearch = search.startsWith("?") ? search.slice(1) : search;
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}${normalizedSearch}`;
}

/* ── Componente ────────────────────────────────────────── */
export function MobileBottomNav({ badgePronti = true }: { badgePronti?: boolean }) {
  const location = useLocation();
  const t = useT();
  const { unreadCount } = useNotifications(badgePronti, { elenco: false });
  const permissions = usePermissions();
  const { role, effectiveCompany } = useAuth();
  const isMobile = useIsMobile();
  const { setOpenMobile } = useSidebar();
  const [appGridOpen, setAppGridOpen] = useState(false);
  // Comprimi la barra durante lo scorrimento della pagina. Liste interne,
  // tabelle orizzontali e finestre non devono spostare la navigazione.
  const [navHidden, setNavHidden] = useState(false);
  useEffect(() => {
    const main = document.getElementById("main-content");
    if (!main) return;
    let lastY = main.scrollTop;
    const onScroll = () => {
      const y = main.scrollTop;
      const dy = y - lastY;
      if (Math.abs(dy) < 8) return; // dead-zone anti-jitter
      setNavHidden(y >= 48 && dy > 0);
      lastY = y;
    };
    main.addEventListener("scroll", onScroll, { passive: true });
    return () => main.removeEventListener("scroll", onScroll);
  }, []);
  const commercialistaParams = new URLSearchParams(location.search);
  // Come in CompanyLayout: chi ha il ruolo dello studio resta in questa vista anche se un link perde i parametri.
  const isCommercialistaMode = commercialistaParams.get("commercialistaMode") === "1" || role === "accountant";
  const commercialistaSearch = isCommercialistaMode
    ? new URLSearchParams({
        commercialistaMode: "1",
        commercialistaCompany: commercialistaParams.get("commercialistaCompany") ?? effectiveCompany?.id ?? "",
        commercialistaCompanyName: commercialistaParams.get("commercialistaCompanyName") ?? effectiveCompany?.name ?? "",
        returnTo: commercialistaParams.get("returnTo") || "/commercialista",
      }).toString()
    : "";

  // Solo su mobile
  if (!isMobile) return null;

  if (isCommercialistaMode) {
    const scopedItems: BottomNavItem[] = [
      { label: "Studio", icon: LayoutDashboard, href: commercialistaParams.get("returnTo") || "/commercialista", exact: true },
      { label: "Fatture", icon: FileText, href: appendSearchToAziendaUrl("/azienda/documenti", commercialistaSearch), exact: true },
      { label: "Ricevute", icon: FileDown, href: appendSearchToAziendaUrl("/azienda/documenti/fatture-ricevute", commercialistaSearch) },
      { label: "Scadenze", icon: CalendarClock, href: appendSearchToAziendaUrl("/azienda/scadenzario", commercialistaSearch) },
    ];

    return (
      <nav
        className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 md:hidden print:hidden"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}
        aria-label={t("Navigazione commercialista")}
      >
        <div className="pointer-events-auto flex h-16 items-stretch rounded-[28px] border border-border/40 bg-background/80 shadow-lg shadow-black/10 backdrop-blur-xl">
          {scopedItems.map((item) => {
            const percorso = item.href.split("?")[0];
            const active = item.exact ? location.pathname === percorso : location.pathname.startsWith(percorso);
            const Icon = item.icon;
            return (
              <Link
                key={item.label}
                to={item.href}
                className="flex-1 flex flex-col items-center justify-center gap-1 relative min-w-0"
                aria-label={t(item.label)}
                aria-current={active ? "page" : undefined}
              >
                <div
                  className={cn(
                    "flex items-center justify-center rounded-2xl transition-all duration-200",
                    active ? "bg-blue-100/90 w-12 h-8" : "w-10 h-8",
                  )}
                >
                  <Icon
                    className={cn(
                      "h-5 w-5 transition-all duration-200",
                      active ? "text-blue-600 stroke-[2.5]" : "text-muted-foreground stroke-[1.5]",
                    )}
                  />
                </div>
                <span
                  className={cn(
                    "text-[10px] leading-none transition-all duration-200",
                    active ? "text-blue-600 font-semibold" : "text-muted-foreground font-medium",
                  )}
                >
                  {t(item.label)}
                </span>
              </Link>
            );
          })}
          <button type="button" onClick={() => setOpenMobile(true)} aria-label={t("Apri menu app")} className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-muted-foreground">
            <span className="flex h-8 w-10 items-center justify-center"><LayoutGrid aria-hidden="true" className="h-5 w-5 stroke-[1.5]" /></span>
            <span className="text-[10px] font-medium leading-none">{t("Menu")}</span>
          </button>
        </div>
      </nav>
    );
  }

  // v8.6.68 — Rimosso il "nascondi nelle impostazioni": l'utente segnalava
  // incoerenza UX. La bottom nav è ora SEMPRE visibile su mobile in modo che
  // navigazione e accesso rapido (Home/Commesse/Chat/Magazzino/App) restino
  // coerenti tra pagine di lavoro e settings.

  // Rileva la sezione corrente e seleziona gli item contestuali
  const section = detectSection(location.pathname, location.search);
  const dynamicItems = (() => {
    if (effectiveCompany?.management_mode === "accounting") return filterAccessible([
      { label: "Prima Nota", icon: NotebookPen, href: "/azienda/prima-nota", permissionKey: "canViewPrimaNota" },
      { label: "Finanza", icon: Euro, href: "/azienda/documenti", permissionKey: "canViewBilling" },
      { label: "Tesoreria", icon: Euro, href: "/azienda/tesoreria", permissionKey: "canViewTesoreria" },
    ], permissions, 2);
    if (permissions.isLoading) return CRUSCOTTO_GENERIC.slice(0, 2);

    switch (section) {
      case "marketing":
        return filterAccessible(MARKETING_ITEMS, permissions, 2);
      case "gestione":
        return filterAccessible(GESTIONE_ITEMS, permissions, 2);
      case "cruscotto": {
        const profileItems = detectCruscottoProfile(permissions);
        return filterAccessible(profileItems, permissions, 2);
      }
    }
  })();

  // Home link: per la sezione gestione punta ad ATTIVITÀ (richiesta utente 2026-06:
  // "quando apro l'app deve finire in attività") — coerente col logo header.
  // La dashboard marketing vuole il suo permesso: senza (tipico del call
  // center) la Home porta ad Attività invece che a una pagina negata.
  const homeMarketing = permissions.isAdmin || permissions.canViewMarketingDashboard;
  const homeHref = effectiveCompany?.management_mode === "accounting" ? accountingHome(permissions) : section === "marketing"
    ? (homeMarketing ? "/azienda/marketing" : permissions.canViewCallcenterDashboard ? "/azienda/call-center" : "/azienda/attivita")
    : section === "cruscotto"
      ? (permissions.isLoading ? "/azienda/cruscotto" : getSmartCruscottoPath(permissions, role))
      : "/azienda/attivita";

  const isHomeActive = section === "marketing" && homeMarketing
    ? location.pathname === "/azienda/marketing" || location.pathname === "/azienda/marketing/"
    : section === "cruscotto"
      ? location.pathname.startsWith("/azienda/cruscotto")
      : location.pathname.startsWith("/azienda/attivita") ||
        location.pathname === "/azienda" || location.pathname === "/azienda/";

  const isActive = (href: string, exact?: boolean) => {
    if (exact) return location.pathname === href;
    return location.pathname.startsWith(href);
  };

  // v8.6.70 — Slot centrale Silvio (punch button):
  // Layout fisso 5 tab: Home | [dynamic1] | ⚫ Silvio | [dynamic2] | App
  // La voce Chat Team viene esposta via App grid (Cruscotto > Chat Team).
  // Silvio è "il cuore pulsante" → 1 tap dalla bottom nav, qualunque pagina.
  const navSlots: Array<
    | { type: "link"; label: string; icon: React.ComponentType<{ className?: string }>; href: string; exact?: boolean; active?: boolean }
    | { type: "silvio" }
    | { type: "app" }
  > = [
    { type: "link", label: "Home", icon: LayoutDashboard, href: homeHref, active: isHomeActive },
    ...(dynamicItems[0] ? [{ type: "link" as const, label: dynamicItems[0].label, icon: dynamicItems[0].icon, href: dynamicItems[0].href }] : []),
    ...(effectiveCompany?.management_mode === "accounting" ? [] : [{ type: "silvio" as const }]),
    ...(dynamicItems[1] ? [{ type: "link" as const, label: dynamicItems[1].label, icon: dynamicItems[1].icon, href: dynamicItems[1].href }] : []),
    { type: "app" },
  ];

  const indiceAttivo = appGridOpen ? navSlots.length - 1 : navSlots.findIndex(slot => (
    slot.type === "link" && (slot.active ?? isActive(slot.href, slot.exact))
  ));

  const bottomNav = (
    <nav
      // "Liquid glass" stile iOS 26 (richiesta utente, rif. video Instagram/App
      // Store): la barra diventa una PILLOLA flottante in vetro traslucido,
      // staccata dai bordi, con la bolla dell'elemento attivo che scivola
      // tra le voci.
      // Overlay flottante (richiesta utente, rif. video Instagram): la pillola
      // NON occupa più una fascia di layout — il contenuto scorre DIETRO il
      // vetro. absolute (non fixed: inaffidabile su Safari iOS in questo
      // layout) dentro il container relative di CompanyLayout; il main ha un
      // padding-bottom equivalente per la raggiungibilità dell'ultimo elemento.
      className="pointer-events-none absolute inset-x-0 bottom-0 z-40 bg-transparent px-3 md:hidden"
      style={{
        // +16px: la pillola sta leggermente più in alto, staccata dall'home indicator.
        paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)",
      }}
      aria-label={t("Navigazione principale")}
    >
      <div className={cn(
        // Scrollando GIÙ la barra NON sparisce (richiesta utente): si attenua
        // e si COMPRIME di più stile Instagram (scala ~80% ancorata in basso +
        // leggero scorrimento verso il basso, icone incluse), restando visibile
        // e cliccabile; si attenuano le voci, non il fondo: i numeri sotto
        // non devono leggersi attraverso. Torna piena scrollando su o vicino al top.
        "pointer-events-auto relative isolate flex h-16 origin-bottom items-stretch rounded-[28px] border border-border/40 bg-background shadow-lg shadow-black/10 transition-[opacity,transform] duration-300 ease-out",
        navHidden && !appGridOpen && "scale-[0.9] translate-y-1 [&>a]:opacity-80 [&>button]:opacity-80 focus-within:scale-100 focus-within:translate-y-0 focus-within:[&>a]:opacity-100 focus-within:[&>button]:opacity-100",
        "motion-reduce:transition-none",
      )}>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-2 flex justify-center transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none"
          style={{
            width: `${100 / navSlots.length}%`,
            transform: `translateX(${Math.max(0, indiceAttivo) * 100}%)`,
            opacity: indiceAttivo < 0 ? 0 : 1,
          }}
        >
          <div className="h-8 w-12 rounded-2xl bg-blue-100/90" />
        </div>
        {navSlots.map((slot) => {
          if (slot.type === "app") {
            return (
              <button
                key="app"
                className="flex-1 flex flex-col items-center justify-center gap-1 relative min-w-0"
                onClick={() => { tabHaptic(); setAppGridOpen(true); }}
                aria-label={t("Apri menu app")}
                type="button"
              >
                <div className="relative flex h-8 w-12 items-center justify-center">
                  <LayoutGrid className={cn(
                    "relative h-5 w-5 stroke-[1.5]",
                    appGridOpen ? "text-blue-600 stroke-[2.5]" : "text-muted-foreground"
                  )} />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 h-4 min-w-[16px] px-1 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center text-[9px] font-bold leading-none">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </div>
                <span className={cn(
                  "text-[10px] leading-none font-medium",
                  appGridOpen ? "text-blue-600 font-semibold" : "text-muted-foreground"
                )}>
                  {t("App")}
                </span>
              </button>
            );
          }

          if (slot.type === "silvio") {
            // Il punch button porta DIRETTAMENTE alla pagina Silvio AI
            // (richiesta utente): niente più sheet chat via evento.
            return (
              <Link
                key="silvio"
                to="/azienda/silvio-ai"
                onClick={tabHaptic}
                className="flex-1 flex flex-col items-center justify-end gap-1 relative min-w-0 pb-1"
                aria-label={t("Apri Silvio AI")}
              >
                {/* Punch button: tondo, gradient arancione, leggermente sollevato */}
                <div className="-mt-4 h-12 w-12 rounded-full bg-gradient-to-br from-orange-500 to-eic-amber text-white flex items-center justify-center shadow-lg shadow-orange-300/50 ring-4 ring-background active:scale-95 transition-transform">
                  <Sparkles className="h-5 w-5 stroke-[2.5]" />
                </div>
                <span className="text-[10px] leading-none font-semibold text-orange-600">
                  Silvio
                </span>
              </Link>
            );
          }

          const active = slot.active !== undefined ? slot.active : isActive(slot.href, slot.exact);
          const Icon = slot.icon;
          return (
            <Link
              key={slot.href}
              to={slot.href}
              onClick={tabHaptic}
              className="flex-1 flex flex-col items-center justify-center gap-1 relative min-w-0"
              aria-label={t(slot.label)}
              aria-current={active ? "page" : undefined}
            >
              <div className="relative flex h-8 w-12 items-center justify-center">
                <Icon
                  className={cn(
                    "relative h-5 w-5 transition-all duration-200",
                    active
                      ? "text-blue-600 stroke-[2.5]"
                      : "text-muted-foreground stroke-[1.5]"
                  )}
                />
              </div>
              <span
                className={cn(
                  "text-[10px] leading-none transition-all duration-200",
                  active
                    ? "text-blue-600 font-semibold"
                    : "text-muted-foreground font-medium"
                )}
              >
                {t(slot.label)}
              </span>
            </Link>
          );
        })}
      </div>
    </nav>
  );

  return (
    <>
      {/* Render diretto (NO createPortal) — su Safari iOS il portal al body
          causa problemi con position:fixed che non viene renderizzato.
          position:fixed funziona correttamente anche senza portal. */}
      {bottomNav}
      {/* App Grid Sheet */}
      <MobileAppGrid open={appGridOpen} onOpenChange={setAppGridOpen} />
    </>
  );
}
