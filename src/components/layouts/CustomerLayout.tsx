import { LogoAzienda } from "@/components/shared/LogoAzienda";
import { useEffect } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Eye, LogOut, PenTool } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useBrandSettings } from "@/hooks/useBrandSettings";
import { applyBrandTheme, clearBrandTheme } from "@/lib/brandTheme";
import { applyBrandFavicon } from "@/lib/brandFavicon";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { useCustomCSS } from "@/hooks/useCustomCSS";
import { usePreviewToken } from "@/hooks/usePreviewToken";
import { PreviewSessionContext } from "@/contexts/PreviewSessionContext";
import {
  ClipboardList,
  HeadphonesIcon,
  User,
  FileText,
  CreditCard,
  CalendarDays,
} from "lucide-react";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";
import { PoweredByBadge } from "@/components/shared/PoweredByBadge";
import { NavLink } from "@/components/NavLink";
import { QuickLoginReturnBanner } from "@/components/admin/QuickLoginReturnBanner";
import { useCustomerUnreadCount } from "@/hooks/useCustomerUnreadCount";
import { CustomerBottomNav } from "@/components/cliente/CustomerBottomNav";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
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
} from "@/components/ui/sidebar";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const navItems = [
  { title: "I Miei Ordini", url: "/cliente", icon: ClipboardList, end: true },
  { title: "Documenti", url: "/cliente/documenti", icon: FileText },
  { title: "Firma", url: "/cliente/firma", icon: PenTool },
  { title: "Pagamenti", url: "/cliente/rate", icon: CreditCard },
  { title: "Appuntamenti", url: "/cliente/appuntamenti", icon: CalendarDays },
  { title: "Assistenza", url: "/cliente/assistenza", icon: HeadphonesIcon },
  { title: "Profilo", url: "/cliente/profilo", icon: User },
];

// Titolo della scheda del browser per pagina: prima restava quello della pagina precedente.
const CUSTOMER_PAGE_TITLES: Record<string, string> = {
  "/cliente": "I miei ordini",
  "/cliente/documenti": "Documenti",
  "/cliente/firma": "Firma documenti",
  "/cliente/rate": "Pagamenti",
  "/cliente/appuntamenti": "Appuntamenti",
  "/cliente/assistenza": "Assistenza",
  "/cliente/assistenza/nuovo": "Nuovo ticket",
  "/cliente/profilo": "Profilo",
  "/cliente/menu": "Menu",
};

export function CustomerLayout() {
  const t = useT();
  const { signOut, company, profile } = useAuth();
  const { effectiveBrand } = useBrandSettings(company?.id);
  useCustomCSS();
  const unreadCount = useCustomerUnreadCount();
  const previewSession = usePreviewToken();
  const location = useLocation();

  useEffect(() => {
    const path = location.pathname;
    const titolo = path.startsWith("/cliente/ordini/")
      ? "Dettaglio ordine"
      : path.startsWith("/cliente/assistenza/") && path !== "/cliente/assistenza/nuovo"
        ? "Ticket"
        : CUSTOMER_PAGE_TITLES[path] ?? "Area cliente";
    const marchio = effectiveBrand.isWhiteLabel && effectiveBrand.platformName
      ? effectiveBrand.platformName
      : company?.name ?? "Area cliente";
    document.title = `${titolo} · ${marchio}`;
  }, [location.pathname, effectiveBrand.isWhiteLabel, effectiveBrand.platformName, company?.name]);

  const initials = (profile?.first_name?.[0] ?? "") + (profile?.last_name?.[0] ?? "");

  // Applica i colori brand al design system (--primary, --accent, sidebar)
  useEffect(() => {
    const restoreFavicon = applyBrandFavicon(effectiveBrand.isWhiteLabel ? effectiveBrand.faviconUrl : null);
    if (effectiveBrand.isWhiteLabel) {
      applyBrandTheme({
        primaryColor: effectiveBrand.primaryColor,
        secondaryColor: effectiveBrand.secondaryColor,
        accentColor: effectiveBrand.accentColor,
        textOnPrimary: effectiveBrand.textOnPrimary,
      });
      if (effectiveBrand.platformName) document.title = effectiveBrand.platformName;
    } else {
      clearBrandTheme();
    }
    return () => { clearBrandTheme(); restoreFavicon(); };
  }, [effectiveBrand]);

  // Cliente bloccato = portale clienti non attivo per la sua azienda (regola nel
  // database, 20280924110000). Il login lo ferma già; questo copre chi arriva
  // con una sessione aperta. L'anteprima dell'admin non passa di qui.
  if (!previewSession.isPreview && (profile as { is_blocked?: boolean | null } | null)?.is_blocked) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-muted/30 px-4">
        <div className="w-full max-w-sm rounded-2xl border bg-background p-6 text-center shadow-sm">
          <h1 className="text-lg font-semibold">{t("Portale clienti non attivo")}</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {t("Il portale clienti non è attivo. Per informazioni contatta l'azienda.")}
          </p>
          <button
            type="button"
            onClick={() => signOut()}
            className="mt-4 inline-flex items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
          >
            <LogOut className="h-4 w-4" /> {t("Esci")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-muted/30">
        {/* Sidebar */}
        <Sidebar collapsible="icon" className="border-r">
          <div className="flex h-14 items-center border-b px-4 group-data-[collapsible=icon]:px-2">
            <Link to="/cliente" className="flex items-center gap-2 overflow-hidden">
              {company?.logo_url ? (
                <LogoAzienda url={company.logo_url} nome={company.name} conSimbolo
                  icona={effectiveBrand.isWhiteLabel ? effectiveBrand.faviconUrl : null} className="h-8 max-w-[180px]" />
              ) : effectiveBrand.platformName ? (
                <span className="font-semibold text-sm truncate">{effectiveBrand.platformName}</span>
              ) : (
                <img src={ediliziaLogo} alt="EdiliziaInCloud" className="h-7" />
              )}
            </Link>
          </div>

          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>{t("Area Cliente")}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {navItems.map((item) => (
                    <SidebarMenuItem key={item.url}>
                      <SidebarMenuButton asChild>
                        <NavLink
                          to={item.url}
                          end={item.end}
                          className="flex items-center gap-3 px-3 py-2 rounded-md text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                          activeClassName="bg-accent text-accent-foreground font-medium"
                        >
                          <item.icon className="h-4 w-4 shrink-0" />
                          <span className="truncate">{t(item.title)}</span>
                          {item.title === "Assistenza" && unreadCount > 0 && (
                            <span className="ml-auto h-5 min-w-5 px-1 bg-destructive text-destructive-foreground rounded-full flex items-center justify-center text-[10px] font-bold">
                              {unreadCount}
                            </span>
                          )}
                        </NavLink>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          {/* Sidebar Footer — user info + logout */}
          <div className="mt-auto border-t p-3">
            <div className="flex items-center gap-3">
              <Avatar className="h-8 w-8 shrink-0">
                <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0 group-data-[collapsible=icon]:hidden">
                <p className="text-sm font-medium truncate">
                  {profile?.first_name} {profile?.last_name}
                </p>
                <p className="text-xs text-muted-foreground truncate">{profile?.email}</p>
              </div>
              <button
                onClick={() => signOut()}
                className="p-1.5 rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors group-data-[collapsible=icon]:hidden"
                title={t("Esci")}
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
            {!effectiveBrand.hidePoweredBy && (
              <div className="mt-2 group-data-[collapsible=icon]:hidden">
                <PoweredByBadge />
              </div>
            )}
          </div>
        </Sidebar>

        {/* Main Area */}
        <div className="flex-1 flex flex-col min-w-0">
          <QuickLoginReturnBanner />

          {/* Preview banner */}
          {previewSession.isPreview && (
            <div className="bg-amber-50 border-b border-amber-300 px-4 py-2 flex items-center gap-2">
              <Eye className="h-4 w-4 text-amber-600 shrink-0" />
              <span className="text-sm text-amber-800 font-medium">
                {t("Modalità SuperAdmin — Visualizzazione come: Cliente (sola lettura)")}
              </span>
            </div>
          )}
          {previewSession.error && (
            <div className="bg-destructive/10 border-b border-destructive/30 px-4 py-2 text-sm text-destructive text-center">{t("Token preview non valido: {error}", { error: String(previewSession.error ?? "") })}</div>
          )}

          {/* Top bar — hidden on mobile (bottom nav replaces it) */}
          <header className="hidden md:flex h-14 border-b bg-background items-center gap-3 px-4 sticky top-0 z-40">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <ClipboardList className="h-4 w-4" />
              <span>{t("Area Cliente")}</span>
              {company?.name && (
                <>
                  <span className="text-muted-foreground/50">·</span>
                  <span className="font-medium text-foreground">{company.name}</span>
                </>
              )}
            </div>
          </header>

          {/* Page Content */}
          <main className="flex-1 p-4 md:p-6 pb-24 md:pb-6">
            {/* Larghezza di lettura: a 1366 px le card arrivavano a 1.078 px. */}
            <div className="mx-auto w-full max-w-5xl">
              <PreviewSessionContext.Provider value={previewSession}>
                <ErrorBoundary title={t("Errore nel caricamento della pagina")} resetKey={location.pathname}>
                  <Outlet />
                </ErrorBoundary>
              </PreviewSessionContext.Provider>
            </div>
          </main>
        </div>

        {/* Mobile bottom navigation */}
        <CustomerBottomNav unreadCount={unreadCount} />
      </div>
    </SidebarProvider>
  );
}

export default CustomerLayout;
