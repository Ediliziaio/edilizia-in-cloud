/**
 * Cornice del portale commercialista: menu, testata e pagina, con le misure del gestionale.
 * Il menu sta in `StudioSidebar`, le voci in `lib/commercialista/menuStudio`.
 */
import { useLayoutEffect, type ReactNode } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Bell, Building2, ChevronRight, Loader2, LogOut } from "lucide-react";
import { QuickLoginReturnBanner } from "@/components/admin/QuickLoginReturnBanner";
import { StudioBarraTelefono, StudioSidebar } from "@/components/accountant/StudioSidebar";
import { LARGHEZZA_MENU } from "@/components/layouts/stileMenu";
import { Button } from "@/components/ui/button";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useMyChangeRequests } from "@/hooks/accountant/useAccountantChangeRequests";
import { useAccountantCompanies, useAccountantFirm, useAccountantNotifications } from "@/hooks/accountant/useAccountantPortalData";
import { doveSonoStudio } from "@/lib/commercialista/menuStudio";
import { BarreTabelle } from "@/components/common/BarreTabelle";
import "@/styles/area-azienda.css";
import "@/styles/cornice-azienda.css";
import "@/styles/telefono-azienda.css";
import "@/styles/area-azienda-scuro.css";
import "@/styles/area-studio.css";
import logo from "@/assets/edilizia-in-cloud-logo.webp";

export default function AccountantLayout({ children }: { children?: ReactNode }) {
  // Come in CompanyLayout, anche le finestre aperte in un portale ereditano il tema.
  useLayoutEffect(() => {
    const classi = document.body.classList;
    const aggiunte = ["eic-azienda", "eic-studio"].filter(c => !classi.contains(c));
    classi.add(...aggiunte);
    return () => classi.remove(...aggiunte);
  }, []);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { signOut, user } = useAuth();
  const { data: firm, isLoading, isError, refetch } = useAccountantFirm();
  const { data: companies = [] } = useAccountantCompanies();
  const { data: notifications = [] } = useAccountantNotifications();
  const { data: richieste = [] } = useMyChangeRequests(firm?.id);
  const esci = async () => { await signOut(); navigate("/commercialista-login"); };

  if (isLoading) return (
    <p role="status" className="flex min-h-dvh items-center justify-center gap-2 bg-muted/30 text-sm text-muted-foreground"><Loader2 aria-hidden="true" className="size-5 animate-spin" /> Caricamento dello studio…</p>
  );
  if (!firm) return (
    <div className="flex min-h-dvh items-center justify-center bg-muted/30 p-6">
      <div className="max-w-md rounded-xl border bg-card p-8 text-center">
        <Building2 aria-hidden="true" className="mx-auto size-10 text-muted-foreground" />
        <h1 className="mt-4 text-xl font-semibold">{isError ? "Impossibile caricare lo studio" : "Nessuno studio collegato"}</h1>
        {isError ? <Button className="mt-6 w-full" onClick={() => void refetch()}>Riprova</Button> : <>
          <p className="mt-2 text-sm text-muted-foreground">Il tuo account non è associato a uno studio commercialista. Chiedi all’assistenza di Edilizia in Cloud di collegarti a uno studio esistente, oppure registrane uno nuovo.</p>
          <Button className="mt-6 w-full" onClick={() => navigate("/commercialista-login?signup=1")}>Registra il tuo studio</Button>
        </>}
        <Button variant="ghost" className="mt-2 w-full" onClick={() => void esci()}><LogOut className="mr-2 h-4 w-4" /> Esci con un altro account</Button>
      </div>
    </div>
  );

  const inbox = companies.filter((c) => c.status === "invited").length + notifications.filter((n) => !n.is_read).length;
  const qui = doveSonoStudio(pathname), Icona = qui?.area?.icon ?? qui?.voce.icon;
  return (
    <SidebarProvider pannelloSotto={1280} aScomparsa chi={user?.id} style={LARGHEZZA_MENU}>
      <StudioSidebar firm={firm} conti={{ inbox, richieste: richieste.filter((r) => r.status === "pending").length }} onEsci={() => void esci()} />
      <div className="flex min-w-0 flex-1 flex-col">
        <QuickLoginReturnBanner />
        <header data-app-header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-3 print:hidden">
          <SidebarTrigger className="hidden md:flex" />
          <Link to="/commercialista" className="flex min-w-0 items-center gap-2 md:hidden"><img src={logo} alt="" className="size-7 shrink-0 object-cover object-left" /><span className="truncate text-sm font-semibold">{firm.name}</span></Link>
          {qui && Icona && (
            <nav aria-label="Percorso della pagina" className="hidden min-w-0 print:hidden items-center gap-1.5 text-xs font-medium text-muted-foreground md:flex">
              <Icona aria-hidden="true" className="size-3.5 shrink-0" />
              {qui.area && <>{qui.area.label}<ChevronRight aria-hidden="true" className="size-3 shrink-0" /></>}
              {pathname.startsWith(`${qui.voce.to}/`) ? <><Link to={qui.voce.to} className="hover:text-foreground hover:underline">{qui.voce.label}</Link><ChevronRight aria-hidden="true" className="size-3 shrink-0" /><span className="text-foreground">Scheda</span></> : <span aria-current="page" className="text-foreground">{qui.voce.label}</span>}
            </nav>
          )}
          <Button asChild variant="ghost" size="icon" className="relative ml-auto h-9 w-9 shrink-0"><Link to="/commercialista/inbox" aria-label={inbox > 0 ? `Inbox, ${inbox} novità` : "Inbox"}>
            <Bell aria-hidden="true" className="h-4 w-4" />
            {inbox > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold text-destructive-foreground">{inbox > 9 ? "9+" : inbox}</span>}
          </Link></Button>
        </header>
        <main id="main-content" aria-label="Contenuto principale" className="min-w-0 flex-1 bg-muted/30 p-3 pb-[calc(6.5rem+env(safe-area-inset-bottom))] md:p-4 xl:p-6 print:bg-transparent print:p-0">
          {children ?? <Outlet />}
          <BarreTabelle />
        </main>
      </div>
      <StudioBarraTelefono inbox={inbox} />
    </SidebarProvider>
  );
}
