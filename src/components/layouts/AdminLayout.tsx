import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { Link, Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { useAdminSidebarBadges, getBadgeForNavItem } from "@/hooks/useAdminSidebarBadges";
import { 
  LayoutDashboard,
  Building,
  LogOut,
  MessageSquare,
  Settings,
  Gift,
  Factory,
  Calculator,
  Blocks,
  Search,
  Megaphone,
  ArrowLeft,
  Mail,
  Sparkles,
  Bot,
  BarChart3,
  Globe,
  Users,
  Activity,
  Plug,
  AlertTriangle,
  FileText,
  Target,
  CalendarDays,
  Zap,
  MessageCircle,
  Wallet,
  Settings2,
  HeartHandshake,
  GraduationCap,
  CheckSquare,
  MessagesSquare,
  Receipt,
  Library,
  HardHat,
  Percent,
  ChevronDown,
  PanelLeftClose,
  type LucideIcon,
} from "lucide-react";
// L'aspetto comune con l'area azienda: colori, schede, tabelle, menu, versione scura.
import "@/styles/area-azienda.css";
import "@/styles/telefono-azienda.css";
import "@/styles/cornice-azienda.css";
import "@/styles/area-azienda-scuro.css";
import { LARGHEZZA_MENU, VOCE_MENU, VOCE_MENU_ATTIVA, VOCE_MENU_COMPATTA, VOCE_MENU_CONTEGGIO } from "@/components/layouts/stileMenu";
import { BarreTabelle } from "@/components/common/BarreTabelle";
import { nomeRuolo } from "@/lib/admin/userDirectory";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { useSidebarSections } from "@/hooks/useSidebarSections";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";
import { ADMIN_SETTINGS_NAV } from "@/config/adminSettingsNav";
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

interface AdminNavItem {
  title: string;
  url: string;
  icon: LucideIcon;
  permission: keyof ReturnType<typeof useSuperAdminPermissions>["permissions"];
  subcategory?: string;
}

// Subcategorie Navigazione — ordine intenzionale: prima le subcategorie
// che hanno multiple voci (rendono accordion), poi quelle con un solo item
// (rendono flat). Visivamente raggruppa i gruppi navigabili in alto e le
// shortcut in fondo, riducendo il "mix accordion/flat" che confonde.
const adminSubcategories: Array<{ id: string; label: string; icon: LucideIcon }> = [
  // ── 1. Accordion (≥2 voci) ───────────────────────────────────────────
  { id: "sa_clienti", label: "Clienti", icon: Building },
  { id: "sa_customer_success", label: "Assistenza", icon: HeartHandshake },
  { id: "sa_revenue", label: "Fatturato", icon: Wallet },
  { id: "sa_prodotto", label: "Prodotto", icon: Blocks },
  // Librerie/listini curati dal super-admin e condivisi con le aziende.
  { id: "sa_listini", label: "Listini & Librerie", icon: Library },
  // ── 2. Flat (1 voce → render diretto come link) ──────────────────────
  { id: "sa_ai", label: "AI", icon: Sparkles },
  { id: "sa_portale", label: "Portale Formazione", icon: GraduationCap },
  { id: "sa_operazioni", label: "Operazioni", icon: Settings2 },
  { id: "sa_growth", label: "Growth", icon: Gift },
];

const adminMarketingSubcategories: Array<{ id: string; label: string; icon: LucideIcon }> = [
  { id: "sa_mkt_crm", label: "CRM", icon: Users },
  { id: "sa_mkt_comunicazione", label: "Comunicazione", icon: Mail },
  { id: "sa_mkt_automation", label: "Automazione & AI", icon: Zap },
];

// Smart defaults: aperte le sezioni più usate quotidianamente.
// Clienti e aziende e Fatturato aperti: gestione clienti e controllo ricavi.
// Customer Success per gestire lifecycle, ticket, onboarding
const ADMIN_SIDEBAR_DEFAULTS: Record<string, boolean> = {
  sa_clienti: true,
  sa_revenue: true,
  sa_ai: false,
  sa_customer_success: true,
  sa_prodotto: false,
  sa_listini: false,
  sa_operazioni: false,
  sa_growth: false,
  sa_mkt_crm: false,
  sa_mkt_comunicazione: false,
  sa_mkt_automation: false,
};

const allNavItems: AdminNavItem[] = [
  // Dashboard rimosso da qui — pinned in cima accanto ad Attività/Chat
  // ─── CLIENTI E AZIENDE — anagrafiche separate dai ricavi ───
  // Aziende è l'item primario perché è la lista dei clienti/paganti
  { title: "Elenco clienti", url: "/admin/aziende", icon: Building, permission: "super_admin", subcategory: "sa_clienti" },
  // Utenti: voce mancante fino alla Fase 2 del piano di risalita. Senza di
  // essa il SuperAdmin non poteva cercare una persona su tutta la piattaforma,
  // vederne sessioni e dispositivi, bloccarla o resettarne la password.
  { title: "Utenti", url: "/admin/utenti", icon: Users, permission: "super_admin", subcategory: "sa_clienti" },
  // ⚡ Hub Fatturato — 5 tab in alto sostituiscono 5 voci sidebar separate
  // (Revenue · Piani · Fatture · Promo · Dunning). Pulisce visualmente la
  // navigazione mantenendo l'accesso a tutti i sotto-strumenti con 1 click.
  { title: "Fatturato", url: "/admin/fatturato", icon: Wallet, permission: "billing_read", subcategory: "sa_revenue" },
  // Clienti-Servizio: relazione ricorrente cliente↔servizio (provvigioni/incassi)
  // — sorgente del tab "Servizi" dell'hub Fatturato. Prima raggiungibile solo via
  //   link dal catalogo Prodotti & Servizi; ora voce di menu sotto Fatturato.
  { title: "Clienti Servizi", url: "/admin/marketing/clienti-servizio", icon: Users, permission: "can_manage_marketing", subcategory: "sa_revenue" },
  // Fatturazione Elettronica — chi usa la FE, volumi, costi e wallet openapi.
  // Insoluti: le quattro domande del recupero crediti (chi, quanto, da quando,
  // cosa succede). Prima rispondeva solo una query SQL scritta a mano.
  { title: "Insoluti", url: "/admin/insoluti", icon: AlertTriangle, permission: "billing_read", subcategory: "sa_revenue" },
  { title: "Fatturazione Elettronica", url: "/admin/fatturazione-elettronica", icon: Receipt, permission: "super_admin", subcategory: "sa_revenue" },
  // ─── AI MANAGEMENT — Hub unico (Operate · Monitor · Config · Memoria
  //     in tab in alto). 4 voci → 1. Coerenza con Fatturato/CS/Operazioni. ──
  { title: "AI", url: "/admin/ai", icon: Sparkles, permission: "super_admin", subcategory: "sa_ai" },
  // ─── CUSTOMER SUCCESS — Hub unico (Dashboard · Assistenza · Lifecycle ·
  //     Onboarding · Playbook in tab in alto). 5 voci → 1. ────────────────
  { title: "Assistenza", url: "/admin/cs", icon: HeartHandshake, permission: "can_manage_companies", subcategory: "sa_customer_success" },
  // ─── PORTALE FORMAZIONE — voce standalone in sidebar ──────────────
  // Modello LMS multi-tenant: corsi interni team Superadmin + grants alle
  // aziende clienti. Sufficientemente importante da meritare voce propria,
  // non un sotto-elemento di Customer Success.
  { title: "Portale Formazione", url: "/admin/portale-formazione", icon: GraduationCap, permission: "super_admin", subcategory: "sa_portale" },
  // ─── PRODOTTO ──────────────────────────────────────────────────────
  { title: "Funzionalità Azienda", url: "/admin/feature-flags", icon: Blocks, permission: "super_admin", subcategory: "sa_prodotto" },
  // Libreria Prezzari Regionali — curata dal super-admin, condivisa con le aziende.
  { title: "Prezzari regionali", url: "/admin/prezzari-regionali", icon: Library, permission: "super_admin", subcategory: "sa_listini" },
  // Libreria listino — curata dal super-admin: modelli di area, prodotti singoli, marche e serie.
  { title: "Libreria listino", url: "/admin/template-articoli", icon: Library, permission: "super_admin", subcategory: "sa_listini" },
  // Manodopera (costo orario) — tariffe orarie edili ufficiali, curate dal super-admin.
  { title: "Manodopera (costo orario)", url: "/admin/manodopera-tariffe", icon: HardHat, permission: "super_admin", subcategory: "sa_listini" },
  // Coefficienti ISTAT della rivalutazione del TFR: li usa il controllo di gestione di tutte le aziende.
  { title: "Coefficienti TFR (ISTAT)", url: "/admin/coefficienti-tfr", icon: Percent, permission: "super_admin", subcategory: "sa_listini" },
  { title: "Annunci", url: "/admin/annunci", icon: Megaphone, permission: "can_view_platform_stats", subcategory: "sa_prodotto" },
  // Salute piattaforma: job falliti, errori ed elementi che richiedono
  // attenzione. Prima un guasto si scopriva quando chiamava il cliente.
  { title: "Salute piattaforma", url: "/admin/salute", icon: Activity, permission: "can_view_platform_stats", subcategory: "sa_operazioni" },
  { title: "Consumi per azienda", url: "/admin/consumi", icon: Activity, permission: "super_admin", subcategory: "sa_operazioni" },
  // Connessioni: integrazioni, chiavi API e webhook. Prima nessuna schermata
  // diceva quale integrazione avesse smesso di funzionare, né quali chiavi
  // fossero vive ma inutilizzate.
  { title: "Connessioni", url: "/admin/connessioni", icon: Plug, permission: "super_admin", subcategory: "sa_operazioni" },
  // Traffico del sito: quali pagine vengono viste, quanto ci si ferma e dove si
  // esce. Dati di prima parte — nessun campionamento, nessun consenso da
  // aspettare — e il crawler del prerender resta fuori dal conteggio.
  { title: "Traffico sito", url: "/admin/sito", icon: BarChart3, permission: "can_view_platform_stats", subcategory: "sa_growth" },
  // Siti e Google: impressioni, clic e posizione da Search Console, visite da
  // GA4, per tutti i siti della rete. Search Console conta più di Analytics
  // quando il problema è che le pagine non vengono indicizzate.
  { title: "Siti e Google", url: "/admin/siti", icon: Globe, permission: "can_view_platform_stats", subcategory: "sa_growth" },
  // ⚠️ "Operazioni" rimosso dalla sidebar principale: è materia di
  //    amministrazione di sistema (sync, alert, import, GDPR, audit) e
  //    duplicava parzialmente "Registro Attività" già presente in
  //    Impostazioni → Sistema. Ora vive lì (/admin/impostazioni/operazioni);
  //    /admin/operazioni rimanda lì tenendo la scheda.
  { title: "Referral", url: "/admin/referral", icon: Gift, permission: "super_admin", subcategory: "sa_growth" },
  { title: "Produttori", url: "/admin/produttori", icon: Factory, permission: "super_admin", subcategory: "sa_growth" },
  { title: "Commercialisti", url: "/admin/commercialisti", icon: Calculator, permission: "super_admin", subcategory: "sa_growth" },
  // /admin/campagne (A/B test su crm_campaigns, vuota) ora rimanda all'Email
  // Marketing. cohort_revenue_view adesso esiste: le coorti hanno la loro voce.
  { title: "Coorti di ricavo", url: "/admin/cohort", icon: BarChart3, permission: "can_view_platform_stats", subcategory: "sa_revenue" },
];

const adminMarketingNavItems: AdminNavItem[] = [
  { title: "Dashboard", url: "/admin/marketing/dashboard", icon: LayoutDashboard, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Outreach", url: "/admin/marketing", icon: BarChart3, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Contatti & Lead", url: "/admin/marketing/contatti", icon: Users, permission: "crm_operatore", subcategory: "sa_mkt_crm" },
  { title: "Form Builder", url: "/admin/marketing/form-builder", icon: FileText, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  // Solo super admin: funzione e tabelle lead_scraper_* rifiutano chiunque altro.
  { title: "Lead Scraper", url: "/admin/marketing/lead-scraper", icon: Search, permission: "super_admin", subcategory: "sa_mkt_crm" },
  { title: "Opportunità", url: "/admin/marketing/opportunita", icon: Target, permission: "crm_operatore", subcategory: "sa_mkt_crm" },
  { title: "Calendario", url: "/admin/marketing/calendario", icon: CalendarDays, permission: "crm_operatore", subcategory: "sa_mkt_crm" },
  { title: "Simulatore ROI", url: "/admin/marketing/simulatore-roi", icon: Calculator, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  // pagine che esistevano ma non si raggiungevano da nessuna parte
  { title: "Report", url: "/admin/marketing/reportistica", icon: BarChart3, permission: "can_manage_marketing", subcategory: "sa_mkt_crm" },
  { title: "Email Marketing", url: "/admin/marketing/email", icon: Mail, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione" },
  { title: "SMS Marketing", url: "/admin/marketing/sms", icon: MessageSquare, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione" },
  // due WhatsApp diversi: quello ufficiale di Meta e quello dal telefono (gateway locale)
  { title: "WhatsApp (Meta)", url: "/admin/marketing/whatsapp", icon: MessageCircle, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione" },
  { title: "WhatsApp dal telefono", url: "/admin/marketing/whatsapp-locale", icon: MessageCircle, permission: "can_manage_marketing", subcategory: "sa_mkt_comunicazione" },
  { title: "Automazioni", url: "/admin/marketing/automazioni", icon: Zap, permission: "can_manage_marketing", subcategory: "sa_mkt_automation" },
  { title: "Agenti AI", url: "/admin/marketing/agenti-ai", icon: Bot, permission: "can_manage_marketing", subcategory: "sa_mkt_automation" },
];

// Tutti gli URL del menu: serve a capire quali voci hanno una figlia
// (match esatto invece che per prefisso).
const TUTTE_LE_VOCI_NAV: string[] = [...allNavItems, ...adminMarketingNavItems].map((i) => i.url);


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
function VoceMenu({ to, icona: Icona, titolo, descrizione, end, badge, titoloBadge }: {
  to: string;
  icona: LucideIcon;
  titolo: string;
  descrizione?: string;
  end?: boolean;
  badge?: ReturnType<typeof getBadgeForNavItem>;
  titoloBadge?: string;
}) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild className={VOCE_MENU_COMPATTA}>
        <NavLink to={to} end={end} title={descrizione} className={VOCE_MENU} activeClassName={VOCE_MENU_ATTIVA}>
          <Icona />
          <span className="min-w-0 truncate">{titolo}</span>
          <Conteggio badge={badge ?? null} title={titoloBadge} />
        </NavLink>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** Un gruppo che si apre: icona, nome e freccia, col fondo tinto quando è aperto. Lo stesso disegno dell'area azienda. */
function GruppoMenu({ nome, icona: Icona, badge, aperto, accesa, onToggle, children }: {
  nome: string;
  icona: LucideIcon;
  badge?: number;
  aperto: boolean;
  /** Dentro c'è la pagina aperta. */
  accesa: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <SidebarGroup className={cn("mx-1.5 w-auto rounded-lg px-1.5 py-0 transition-colors duration-200", aperto ? "bg-sidebar-accent/70 pb-1" : "hover:bg-sidebar-accent/40")}>
      <button type="button" onClick={onToggle} aria-expanded={aperto} data-accesa={aperto || accesa ? "" : undefined} data-qui={accesa && !aperto ? "" : undefined}
        className="menu-area-titolo group flex w-full items-center justify-between rounded-lg px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
        <span className="flex min-w-0 items-center gap-3">
          <Icona className="h-4 w-4 shrink-0" />
          <span className="truncate">{nome}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {!!badge && badge > 0 && <span className={cn("inline-flex items-center bg-orange-500 text-white", VOCE_MENU_CONTEGGIO)}>{badge > 99 ? "99+" : badge}</span>}
          <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform duration-200 group-hover:opacity-100", aperto && "rotate-180")} />
        </span>
      </button>
      {aperto && <SidebarGroupContent><SidebarMenu>{children}</SidebarMenu></SidebarGroupContent>}
    </SidebarGroup>
  );
}

/** In fondo al menu: chi sei, le impostazioni e l'uscita, nello stesso riquadro dell'area azienda. */
function RiquadroProfilo({ impostazioni }: { impostazioni?: boolean }) {
  const t = useT();
  const { signOut, profile, role } = useAuth();
  const { toggleSidebar, isMobile: aPannello } = useSidebar();
  const nome = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || "Superadmin";
  const bottone = "h-8 w-full justify-start gap-3 px-3 text-[13px] font-normal text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-foreground";
  return (
    <div className="mt-auto border-t border-sidebar-border px-1.5 py-3">
      <div className="menu-profilo rounded-xl border border-sidebar-border bg-sidebar-accent/50 px-[5px] py-2">
        <div className="mb-2 flex items-center gap-3 px-1">
          <Avatar className="h-8 w-8 ring-2 ring-sidebar-border">
            <AvatarImage src={profile?.avatar_url ?? undefined} alt="Avatar" />
            <AvatarFallback className="bg-sidebar-primary/10 text-xs font-semibold text-sidebar-primary">
              {profile?.first_name?.[0]}{profile?.last_name?.[0]}
            </AvatarFallback>
          </Avatar>
          <div className="menu-sfuma min-w-0 flex-1">
            <p dir="auto" className="truncate text-sm font-medium">{nome}</p>
            <p className="truncate text-xs text-muted-foreground">{role ? nomeRuolo(role) : ""}</p>
          </div>
          {aPannello && (
            <button type="button" onClick={toggleSidebar} aria-label={t("Chiudi menu")} title={t("Chiudi menu")}
              className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground">
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex flex-col gap-0.5">
          {impostazioni && (
            <Button asChild variant="ghost" size="sm" className={bottone}>
              <Link to="/admin/impostazioni"><Settings className="h-4 w-4" /><span className="menu-sfuma">{t("Impostazioni")}</span></Link>
            </Button>
          )}
          <Button variant="ghost" size="sm" className={bottone} onClick={() => signOut()}>
            <LogOut className="h-4 w-4" /><span className="menu-sfuma">{t("Esci")}</span>
          </Button>
        </div>
      </div>
    </div>
  );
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
      items: group.items.filter(
        (item) =>
          canAccess(item) &&
          matchesAdminSearch(search, item.label, item.description, group.group)
      ),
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
            <h2 className="menu-sfuma mb-2 px-2 text-base font-semibold">{t("Impostazioni")}</h2>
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
                      <VoceMenu key={item.id} to={item.url} icona={item.icon} titolo={t(item.label)} descrizione={t(item.description)} />
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))
          )}
        </div>
        <RiquadroProfilo />
      </SidebarContent>
    </Sidebar>
  );
}

function AdminMainSidebar() {
  const t = useT();
  const { pathname } = useLocation();
  const { permissions } = useSuperAdminPermissions();
  const { data: sidebarBadges } = useAdminSidebarBadges();
  useChiudiPannello();

  // Una voce il cui URL e' prefisso di un'altra (es. /whatsapp-locale e
  // /whatsapp-locale/campagne) deve fare match ESATTO, altrimenti sulla pagina
  // figlia risultano evidenziate entrambe.
  const urlHaFigli = (url: string) =>
    TUTTE_LE_VOCI_NAV.some((u) => u !== url && u.startsWith(url + "/"));
  const [navSearch, setNavSearch] = useState("");
  const allAdminNavItems = [...allNavItems, ...adminMarketingNavItems];
  const { toggle, isOpen } = useSidebarSections({
    navItems: allAdminNavItems,
    storageKey: "admin_sidebar_sections_state",
    defaultState: ADMIN_SIDEBAR_DEFAULTS,
  });

  const filteredNavItems = allNavItems.filter(
    (item) => permissions[item.permission] === true && matchesAdminSearch(navSearch, item.title, t(item.title), adminSubcategories.find(sub => sub.id === item.subcategory)?.label, item.url)
  );

  const filteredMarketingItems = adminMarketingNavItems.filter(
    (item) => permissions[item.permission] === true && matchesAdminSearch(navSearch, item.title, t(item.title), adminMarketingSubcategories.find(sub => sub.id === item.subcategory)?.label, item.url)
  );

  const badgeDi = (url: string) => getBadgeForNavItem(url, sidebarBadges);
  const accesa = (item: AdminNavItem) =>
    item.url === "/admin/marketing" || urlHaFigli(item.url) ? pathname === item.url : pathname === item.url || pathname.startsWith(item.url + "/");
  const voce = (item: AdminNavItem) => (
    <VoceMenu key={item.url} to={item.url} icona={item.icon} titolo={t(item.title)} badge={badgeDi(item.url)}
      end={item.url === "/admin" || item.url === "/admin/marketing" || urlHaFigli(item.url)} />
  );

  /* Regola UX: una macrocategoria con sotto una sola voce è rumore visivo (cliccando vai dritto al figlio).
       • 1 voce  → la voce appare diretta, senza gruppo.
       • 2 o più → gruppo che si apre. */
  const gruppi = (categorie: typeof adminSubcategories, voci: AdminNavItem[]) => categorie.map((sub) => {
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
        badge={items.reduce((somma, i) => somma + (badgeDi(i.url)?.count ?? 0), 0)}
        aperto={!!navSearch.trim() || isOpen(sub.id)}
        accesa={items.some(accesa)}
        onToggle={() => { if (!navSearch.trim()) toggle(sub.id); }}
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
            <span className="menu-sfuma mr-8 inline-flex items-center gap-1 rounded-full bg-orange-500/15 px-2 py-0.5 text-xs font-semibold text-orange-600 dark:text-orange-400" title={t("Manutenzione attiva")}>
              🔧
            </span>
          )}
        </div>
        <CompanyQuickEnterPopover placement="sidebar" />
        <div className="relative">
          <Search aria-hidden="true" className="absolute left-[13px] top-[9px] h-3.5 w-3.5 text-muted-foreground" />
          <Input type="search" aria-label="Cerca nel menu superadmin" placeholder="Cerca una sezione…" value={navSearch} onChange={(e) => setNavSearch(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && navSearch) { e.preventDefault(); setNavSearch(""); } }} className="h-8 bg-card pl-8 text-xs" />
        </div>
        {navSearch.trim() && <p role="status" className="menu-sfuma px-1 text-xs text-muted-foreground">{filteredNavItems.length + filteredMarketingItems.length} sezioni trovate</p>}
      </div>
      <SidebarContent className="flex flex-col" onClick={(event) => { if (event.target instanceof Element && event.target.closest("a[href]")) setNavSearch(""); }}>
        {/* Le voci di tutti i giorni, sempre in cima: Dashboard, Attività, Email, Chat. */}
        {(permissions.can_manage_companies || permissions.can_manage_tickets) && (
          <>
            <SidebarGroup className="mx-1.5 w-auto px-1.5 pb-0 pt-2">
              <SidebarGroupContent>
                <SidebarMenu>
                  {permissions.can_view_platform_stats && <VoceMenu to="/admin" end icona={LayoutDashboard} titolo={t("Dashboard")} />}
                  {permissions.can_manage_companies && (
                    <VoceMenu to="/admin/attivita" icona={CheckSquare} titolo={t("Attività")} badge={badgeDi("/admin/attivita")}
                      titoloBadge={sidebarBadges
                        ? `${sidebarBadges.openTasks} task aperti${sidebarBadges.overdueTasks ? ` · ${sidebarBadges.overdueTasks} in ritardo` : ""}${sidebarBadges.dueTodayTasks ? ` · ${sidebarBadges.dueTodayTasks} oggi` : ""}`
                        : undefined} />
                  )}
                  {/* "Triage AI" rimosso dalla sidebar: il triage è integrato nella toolbar del client /admin/email. */}
                  {permissions.can_manage_companies && <VoceMenu to="/admin/email" icona={Mail} titolo="Email" badge={badgeDi("/admin/email")} />}
                  {/* Silvio vive come canale dentro /admin/chat, come per le aziende. */}
                  {permissions.can_manage_companies && <VoceMenu to="/admin/chat" icona={MessagesSquare} titolo={t("Chat")} badge={badgeDi("/admin/chat")} />}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            {/* Filo fra le voci di tutti i giorni e le sezioni */}
            <div className="mx-4 border-t border-sidebar-border/60" />
          </>
        )}

        {filteredNavItems.length > 0 && gruppi(adminSubcategories, filteredNavItems)}

        {filteredMarketingItems.length > 0 && (
          <>
            <div className="mx-4 border-t border-sidebar-border/60 pt-2">
              <p className="menu-sfuma px-2 text-xs text-muted-foreground">{t("Marketing")}</p>
            </div>
            {gruppi(adminMarketingSubcategories, filteredMarketingItems)}
          </>
        )}

        <RiquadroProfilo impostazioni />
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
  const isSettingsRoute = location.pathname.startsWith("/admin/impostazioni");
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
