/**
 * La cornice delle quattro dashboard (23/12/2026): titolo, schede e periodo.
 *
 * Prima erano quattro pagine con quattro testate diverse, e tre si raggiungevano solo da un
 * menu dietro un'icona. Qui è una rotta madre: cambiando scheda si ricarica soltanto il
 * contenuto sotto, titolo e barra restano fermi. Gli indirizzi sono quelli di sempre.
 */
import { Suspense, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { Gauge, HardHat, Headphones, LayoutGrid, MoreHorizontal, Printer, RefreshCw, Settings2, TrendingUp, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { PostoFiltri } from "@/components/dashboard/PostoFiltri";
import { SceltaPeriodo } from "@/components/dashboard/SceltaPeriodo";
import { useIsMobile } from "@/hooks/use-mobile";
import { usePermissions, type Permissions } from "@/hooks/usePermissions";
import { useDashboards } from "@/lib/dashboardBuilder/hooks";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type PermessoScheda = "canViewCruscotto" | "canViewDashboard" | "canViewMarketingDashboard" | "canViewCallcenterDashboard";

interface SchedaCruscotto {
  id: string;
  label: string;
  url: string;
  icon: LucideIcon;
  permesso: PermessoScheda & keyof Permissions;
  /** I suoi numeri seguono il periodo scelto: altrimenti il comando non c'è. */
  conPeriodo: boolean;
  /** Dal telefono `/azienda` apre le Attività (AziendaIndex): offrirla porterebbe altrove. */
  soloComputer?: boolean;
}

const SCHEDE: readonly SchedaCruscotto[] = [
  { id: "economico", label: "Economico", url: "/azienda/cruscotto/aziendale", icon: LayoutGrid, permesso: "canViewCruscotto", conPeriodo: true },
  { id: "operativo", label: "Operativo", url: "/azienda", icon: HardHat, permesso: "canViewDashboard", conPeriodo: false, soloComputer: true },
  { id: "marketing", label: "Marketing", url: "/azienda/marketing", icon: TrendingUp, permesso: "canViewMarketingDashboard", conPeriodo: true },
  { id: "call-center", label: "Call center", url: "/azienda/call-center", icon: Headphones, permesso: "canViewCallcenterDashboard", conPeriodo: true },
];

/** Il posto del contenuto mentre arriva la pagina: stessa forma, così sotto la barra non salta niente. */
export function AttesaCruscotto() {
  const t = useT();
  return (
    <div role="status" aria-label={t("Caricamento")} className="space-y-3">
      <div className="grid gap-3 xl:grid-cols-2">
        <Skeleton className="h-56 rounded-xl" />
        <Skeleton className="h-56 rounded-xl max-xl:hidden" />
      </div>
      <Skeleton className="h-40 rounded-xl" />
    </div>
  );
}

/** Le dashboard costruite dall'azienda: si leggono solo quando si apre il menu. */
function VociPersonalizzate() {
  const t = useT();
  const navigate = useNavigate();
  const { data: dashboards = [] } = useDashboards();
  return (
    <>
      {dashboards.length > 0 && <DropdownMenuLabel className="text-xs">{t("Le tue dashboard")}</DropdownMenuLabel>}
      {dashboards.map((d) => (
        <DropdownMenuItem key={d.id} onSelect={() => navigate(`/azienda/cruscotto?d=${d.id}`)}>
          <span className="truncate">{d.name}</span>
        </DropdownMenuItem>
      ))}
      <DropdownMenuItem onSelect={() => navigate("/azienda/cruscotto/gestisci")}>
        <Settings2 aria-hidden="true" className="mr-2 h-4 w-4" />
        {t("Dashboard personalizzate")}
      </DropdownMenuItem>
      <DropdownMenuSeparator />
    </>
  );
}

export default function CorniceCruscotti() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const permessi = usePermissions();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const [postoFiltri, setPostoFiltri] = useState<HTMLElement | null>(null);

  const indirizzo = pathname.replace(/\/+$/, "");
  const corrente = SCHEDE.find((s) => s.url === indirizzo) ?? SCHEDE[0];
  const visibili = permessi.isLoading ? [] : SCHEDE.filter((s) => (permessi.isAdmin || permessi[s.permesso]) && !(s.soloComputer && isMobile));
  const conTestata = !permessi.isLoading && !(corrente.soloComputer && isMobile);

  return (
    <div className="eic-workspace">
      {conTestata && (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="eic-workspace-icon eic-icona-pagina"><Gauge aria-hidden="true" className="size-5" /></span>
            <h1 className="text-xl font-bold leading-tight tracking-tight max-sm:text-lg">{t("Cruscotto")}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div ref={setPostoFiltri} className="contents" />
            {corrente.conPeriodo && <SceltaPeriodo />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-8 w-8 max-sm:hidden" aria-label={t("Altro")}>
                  <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                {(permessi.isAdmin || permessi.canViewCruscotto) && <VociPersonalizzate />}
                <DropdownMenuItem onSelect={() => void queryClient.refetchQueries({ type: "active" })}>
                  <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />
                  {t("Aggiorna i dati")}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => window.setTimeout(() => window.print(), 150)}>
                  <Printer aria-hidden="true" className="mr-2 h-4 w-4" />
                  {t("Stampa / PDF")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>
      )}
      <Tabs value={corrente.id} onValueChange={(id) => { const s = SCHEDE.find((x) => x.id === id); if (s) navigate(s.url); }} className="space-y-3">
        {conTestata && visibili.length > 1 && (
          <div className="eic-barra-fissa print:hidden">
            <WorkspaceTabs label={t("Dashboard")} selected={corrente.id} items={visibili.map(({ id, label, icon }) => ({ id, label: t(label), icon }))} />
          </div>
        )}
        <TabsContent value={corrente.id} className="mt-0">
          <PostoFiltri.Provider value={postoFiltri}>
            <Suspense fallback={<AttesaCruscotto />}>
              <Outlet />
            </Suspense>
          </PostoFiltri.Provider>
        </TabsContent>
      </Tabs>
    </div>
  );
}
