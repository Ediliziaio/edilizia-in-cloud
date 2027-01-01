/**
 * La barra in basso da telefono, area azienda: Home · le due sezioni del proprio lavoro · «+» in mezzo · Altro.
 * Le voci le decide `lib/navigazione/barraTelefono` secondo i permessi e non cambiano passando da una pagina all'altra.
 * Silvio sta in «Altro» dal 25/12/2026 (Florin: «non serve avere Silvio in mezzo nell'app mobile»).
 */
import { accountingHome } from "@/lib/companyManagementMode";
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
  Briefcase, CalendarClock, CalendarDays, CalendarRange, CheckSquare, ClipboardList, Euro, FileDown, FileText, House, LayoutDashboard,
  LayoutGrid, Mail, MessagesSquare, NotebookPen, Package, PackageCheck, Plus, Target, UserPlus, Users,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useNotifications } from "@/hooks/useNotifications";
import { usePermissions } from "@/hooks/usePermissions";
import { useVociTelefono } from "@/hooks/useVociTelefono";
import { useIsMobile } from "@/hooks/use-mobile";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useSidebar } from "@/components/ui/sidebar";
import { MobileAppGrid } from "@/components/layouts/MobileAppGrid";
import { useAuth } from "@/contexts/AuthContext";
import { creazioni, postoAcceso, sezioniBarra, type IconaBarra, type IconaCrea } from "@/lib/navigazione/barraTelefono";
import { actionDestinationUrl } from "@/lib/authorization/navigationAccess";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/* ── Tipi ──────────────────────────────────────────────── */
interface BottomNavItem {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  href: string;
  exact?: boolean;
}

const ICONE: Record<IconaBarra, React.ComponentType<{ className?: string }>> = {
  commesse: ClipboardList, programma: CalendarRange, opportunita: Target, calendario: CalendarDays, clienti: Users, magazzino: Package,
  fatture: Euro, email: Mail, chat: MessagesSquare, prima_nota: NotebookPen, tesoreria: Euro,
};
const ICONE_CREA: Record<IconaCrea, React.ComponentType<{ className?: string }>> = {
  programma: CalendarRange, rapportino: NotebookPen, arrivo: PackageCheck, attivita: CheckSquare, commessa: Briefcase, cliente: UserPlus,
};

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
  const { apribili, inArrivo } = useVociTelefono();
  const [appGridOpen, setAppGridOpen] = useState(false);
  const [creaAperto, setCreaAperto] = useState(false);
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
        data-barra-basso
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

  // Finché i permessi non sono arrivati i posti restano vuoti: niente voci che poi spariscono sotto il dito.
  const pronto = !permissions.isLoading && !inArrivo;
  const soloContabilita = effectiveCompany?.management_mode === "accounting";
  const homeHref = soloContabilita ? accountingHome(permissions) : "/azienda/attivita";
  const sezioni = pronto ? sezioniBarra(permissions, apribili, soloContabilita).map((v) => ({ ...v, url: actionDestinationUrl(v.url, permissions) })) : [];
  const daCreare = pronto ? creazioni(permissions, apribili, soloContabilita) : [];
  const conCrea = !pronto || daCreare.length > 0;

  type Posto = { tipo: "voce"; nome: string; url: string; icona: React.ComponentType<{ className?: string }> } | { tipo: "crea" } | { tipo: "altro" } | { tipo: "vuoto"; id: number };
  const sezione = (n: number): Posto[] => {
    const v = sezioni[n];
    return v ? [{ tipo: "voce", nome: v.nome, url: v.url, icona: ICONE[v.id] }] : pronto ? [] : [{ tipo: "vuoto", id: n }];
  };
  const posti: Posto[] = [
    { tipo: "voce", nome: "Home", url: homeHref, icona: House },
    ...sezione(0),
    ...(conCrea ? [{ tipo: "crea" as const }] : []),
    ...sezione(1),
    { tipo: "altro" },
  ];
  const attivo = appGridOpen ? posti.length - 1
    : postoAcceso(posti.map((p) => ({ url: p.tipo === "voce" ? p.url : "" })), location.pathname === "/azienda" ? homeHref : location.pathname, location.search);

  /** Ritoccare la voce accesa riporta in cima alla pagina, come nelle altre app del telefono. */
  const tocca = (url: string) => (e: React.MouseEvent) => {
    tabHaptic();
    if (`${location.pathname}${location.search}` !== url) return;
    e.preventDefault();
    document.getElementById("main-content")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const postoClasse = "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-1";
  const nomeClasse = (acceso: boolean) => cn("max-w-full truncate text-[11px] leading-none max-[359px]:text-[10px]", acceso ? "segno-marchio font-semibold text-blue-600" : "font-medium text-muted-foreground");

  return (
    <>
      {/* `absolute`, non `fixed`: su Safari iOS fixed non regge in questo guscio. Il <main> ha il margine in fondo per non finirci sotto. */}
      <nav
        data-barra-basso
        data-nav-telefono
        className="pointer-events-none absolute inset-x-0 bottom-0 z-40 bg-transparent px-3 md:hidden"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}
        aria-label={t("Navigazione principale")}
      >
        <div className={cn(
          // Scorrendo in giù la barra si stringe un po' ma resta leggibile e si può toccare; il fondo è pieno.
          "pointer-events-auto relative isolate flex h-16 origin-bottom items-stretch rounded-[28px] border border-border/40 bg-background shadow-lg shadow-black/10 transition-transform duration-200 ease-out motion-reduce:transition-none",
          navHidden && !appGridOpen && !creaAperto && "translate-y-1 scale-[0.93] focus-within:translate-y-0 focus-within:scale-100",
        )}>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-0 top-2 flex justify-center transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-none"
            style={{ width: `${100 / posti.length}%`, transform: `translateX(${Math.max(0, attivo) * 100}%)`, opacity: attivo < 0 ? 0 : 1 }}
          >
            <div className="segno-marchio h-8 w-12 rounded-2xl bg-blue-100/90 dark:bg-blue-500/20" />
          </div>
          {posti.map((posto, n) => {
            const acceso = n === attivo;
            if (posto.tipo === "vuoto") return <span key={`vuoto-${posto.id}`} className="flex-1" />;
            if (posto.tipo === "altro") return (
              <button key="altro" type="button" className={postoClasse} aria-label={t("Altro: tutte le sezioni")} aria-haspopup="dialog" aria-expanded={appGridOpen}
                onClick={() => { tabHaptic(); setAppGridOpen(true); }}>
                <span className="relative flex h-8 w-12 items-center justify-center">
                  <LayoutGrid className={cn("relative h-5 w-5", acceso ? "segno-marchio stroke-[2.5] text-blue-600" : "stroke-[1.5] text-muted-foreground")} />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold leading-none text-destructive-foreground">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </span>
                <span className={nomeClasse(acceso)}>{t("Altro")}</span>
              </button>
            );
            if (posto.tipo === "crea") return (
              <Popover key="crea" open={creaAperto} onOpenChange={setCreaAperto}>
                <PopoverTrigger asChild>
                  <button type="button" disabled={!pronto} onClick={tabHaptic} aria-label={t("Aggiungi")} className={cn(postoClasse, "group")}>
                    <span className="segno-marchio flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-orange-600 to-orange-500 text-white shadow-md shadow-orange-500/30 transition-transform duration-150 group-active:scale-95 motion-reduce:transition-none">
                      <Plus className={cn("h-6 w-6 stroke-[2.5] transition-transform duration-150 motion-reduce:transition-none", creaAperto && "rotate-45")} aria-hidden="true" />
                    </span>
                  </button>
                </PopoverTrigger>
                <PopoverContent side="top" align="center" sideOffset={14} collisionPadding={12} className="w-[min(18rem,calc(100vw-1.5rem))] rounded-2xl p-1.5 duration-150">
                  <p className="px-2.5 pb-1 pt-1.5 text-xs font-medium text-muted-foreground">{t("Cosa vuoi aggiungere?")}</p>
                  {daCreare.map((v) => {
                    const Icona = ICONE_CREA[v.id];
                    return (
                      <Link key={v.id} to={v.url} onClick={() => { tabHaptic(); setCreaAperto(false); }}
                        className="flex min-h-12 items-center gap-3 rounded-xl px-2.5 text-[15px] font-medium text-foreground active:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                        <Icona className="segno-marchio h-5 w-5 shrink-0 stroke-[1.75] text-orange-600" aria-hidden="true" />
                        {t(v.nome)}
                      </Link>
                    );
                  })}
                </PopoverContent>
              </Popover>
            );
            const Icona = posto.icona;
            return (
              <Link key={posto.url} to={posto.url} onClick={tocca(posto.url)} className={postoClasse} aria-current={acceso ? "page" : undefined}>
                <span className="relative flex h-8 w-12 items-center justify-center">
                  <Icona className={cn("relative h-5 w-5", acceso ? "segno-marchio stroke-[2.5] text-blue-600" : "stroke-[1.5] text-muted-foreground")} />
                </span>
                <span className={nomeClasse(acceso)}>{t(posto.nome)}</span>
              </Link>
            );
          })}
        </div>
      </nav>
      <MobileAppGrid open={appGridOpen} onOpenChange={setAppGridOpen} />
    </>
  );
}
