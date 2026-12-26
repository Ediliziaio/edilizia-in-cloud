/**
 * La cornice del Cruscotto (23/12/2026): titolo, schede e periodo, per le quattro dashboard e per
 * quelle create. È una rotta madre: cambiando scheda si ricarica soltanto il contenuto sotto, titolo
 * e barra restano fermi. Gli indirizzi delle quattro sono quelli di sempre.
 */
import { TestataScheda } from "@/components/orders/TestataScheda";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Outlet, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Copy, Gauge, LayoutDashboard, MoreHorizontal, Pencil, Plus, Printer, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { ElencoDashboard, type VoceDashboard } from "@/components/dashboard/ElencoDashboard";
import { iconaColorata } from "@/components/dashboard/iconaColorata";
import { PostoFiltri } from "@/components/dashboard/PostoFiltri";
import { SceltaPeriodo } from "@/components/dashboard/SceltaPeriodo";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useBlocchiSalvati } from "@/hooks/useBlocchiSalvati";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { leggiBlocchi, seguonoIlPeriodo } from "@/lib/cruscotto/blocchi";
import { tintaDashboard } from "@/lib/cruscotto/modelli";
import { areeVisibili, SCHEDE } from "@/lib/cruscotto/schede";
import { TINTA_SCHEDA } from "@/lib/cruscotto/tinte";
import { setDefaultDashboard } from "@/lib/dashboardBuilder/api";
import { useDashboard, useDashboards, useSaveDashboard } from "@/lib/dashboardBuilder/hooks";
import type { DashboardListItem, GetDashboardResult } from "@/lib/dashboardBuilder/types";
import { dashboardPredefinita, getSmartCruscottoPath } from "@/lib/dashboardRouting";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import "@/styles/cruscotti.css";

const NuovaDashboard = lazy(() => import("@/components/dashboard/NuovaDashboard").then((m) => ({ default: m.NuovaDashboard })));

/** Quelle create stanno nella barra accanto alle quattro; tutte insieme, nell'elenco sotto il titolo. */
const CREATE_IN_BARRA = { computer: 5, telefono: 2 };
const urlCreata = (id: string) => `/azienda/cruscotto?d=${id}`;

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

const ELENCO = ["dashboard-builder", "list"];

/** Duplica ed elimina: valgono solo per una dashboard creata. */
function useAzioniCreata(aperta: GetDashboardResult | undefined) {
  const t = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const salva = useSaveDashboard();
  const elimina = useMutation({
    mutationFn: async (id: string) => {
      // Dalla tabella, non dalla RPC: quella rifiuta chi amministra se la dashboard è di un collega.
      const { data, error } = await supabase.from("dashboards" as never).delete().eq("id", id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("non eliminata");
    },
    onSuccess: (_esito, id) => {
      // Via subito dall'elenco: se era quella che si apre per prima, il Cruscotto la cercherebbe ancora.
      queryClient.setQueryData<DashboardListItem[]>(ELENCO, (prima) => prima?.filter((d) => d.id !== id));
      navigate("/azienda/cruscotto", { replace: true });
      void queryClient.invalidateQueries({ queryKey: ELENCO });
      toast.success(t("Dashboard eliminata."));
    },
    onError: () => toast.error(t("Non eliminata: riprova.")),
  });
  const duplica = async () => {
    if (!aperta?.version) return;
    try {
      const { dashboard_id } = await salva.mutateAsync({ name: t("{nome} (copia)", { nome: aperta.dashboard.name }), scope: "personal", icon: aperta.dashboard.icon, layout: aperta.version.layout });
      navigate(urlCreata(dashboard_id));
      toast.success(t("Copia creata: è solo tua."));
    } catch { toast.error(t("Non duplicata: riprova.")); }
  };
  return { duplica, elimina };
}

/** Quale si apre entrando nel Cruscotto. `null` = di nuovo quella di partenza. */
function useApriPerPrima(attuale: string | undefined) {
  const t = useT();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string | null) => {
      if (id) return setDefaultDashboard(id);
      const { error } = await supabase.from("dashboards" as never).update({ is_default: false } as never).eq("id", attuale!);
      if (error) throw error;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ELENCO }),
    onError: () => toast.error(t("Non salvata: riprova.")),
  });
}

export default function CorniceCruscotti() {
  const t = useT();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [indirizzo, setIndirizzo] = useSearchParams();
  const permessi = usePermissions();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const [postoFiltri, setPostoFiltri] = useState<HTMLElement | null>(null);
  const [nuova, setNuova] = useState(false);
  const [daEliminare, setDaEliminare] = useState(false);

  const qui = pathname.replace(/\/+$/, "");
  const idCreata = qui === "/azienda/cruscotto" ? indirizzo.get("d") : null;
  const scheda = SCHEDE.find((s) => s.url === qui) ?? SCHEDE[0];
  const aree = areeVisibili(permessi);
  const visibili = SCHEDE.filter((s) => aree.has(s.id) && !(s.soloComputer && isMobile));

  const puoCreare = useFeatureAccess("dashboard_builder_v1").isEnabled && aree.size > 0;
  const elenco = useDashboards(puoCreare);
  const create = useMemo(() => elenco.data ?? [], [elenco.data]);
  const { data: aperta } = useDashboard(idCreata);
  const inBarra = create.filter((d, i) => i < CREATE_IN_BARRA[isMobile ? "telefono" : "computer"] || d.id === idCreata);
  const altre = create.filter((d) => !inBarra.includes(d));
  const { duplica, elimina } = useAzioniCreata(aperta);

  // ── Chi vede ognuna, e quale si apre per prima ──
  const { role } = useAuth();
  const mia = dashboardPredefinita(create);
  const apriPerPrima = useApriPerPrima(mia?.id);
  const diPartenza = SCHEDE.find((s) => s.url === getSmartCruscottoPath(permessi, role))?.id;
  const cambiaPrima = (id: string | null) => (permessi.solaLettura ? undefined : () => apriPerPrima.mutate(id));
  const chiVede = (d: { scope: string; is_owner?: boolean }) => [
    d.scope === "personal" ? t("La vedi solo tu") : d.scope === "company" ? t("La vede tutta l'azienda") : t("La vede chi ha un certo ruolo"),
    d.is_owner === false && t("di un collega"),
  ].filter(Boolean).join(" · ");

  const standard = useBlocchiSalvati(scheda.id);
  const blocchi = useMemo(() => (idCreata ? leggiBlocchi(aperta?.version?.layout?.widgets) : standard), [idCreata, aperta, standard]);
  const scrivania = !isMobile && !permessi.solaLettura;
  const puoModificare = scrivania && (idCreata ? !!aperta?.can_edit : aree.has(scheda.id));
  const inModifica = puoModificare && indirizzo.get("modifica") === "1";
  const conTestata = !permessi.isLoading && !(!idCreata && scheda.soloComputer && isMobile);
  // Una dashboard aperta da un collegamento può non essere (ancora) nell'elenco: la sua scheda c'è lo stesso.
  const schedeCreate = idCreata && aperta?.dashboard && !inBarra.some((d) => d.id === idCreata) ? [...inBarra, aperta.dashboard] : inBarra;
  const schede = [
    ...visibili.map(({ id, label, icon }) => ({ id: id as string, label: t(label), icon: iconaColorata(icon, TINTA_SCHEDA[id]) })),
    ...schedeCreate.map((d) => ({ id: d.id, label: d.name, icon: iconaColorata(LayoutDashboard, tintaDashboard(d.icon)) })),
  ];
  const corrente = idCreata ?? scheda.id;
  const vociPronte: VoceDashboard[] = visibili.map((s) => ({
    id: s.id, nome: t(s.label), chi: t("La vede chi ha il permesso"), prima: !mia && s.id === diPartenza,
    onPrima: mia && s.id === diPartenza ? cambiaPrima(null) : undefined,
  }));
  const nonInElenco = idCreata && aperta?.dashboard && !create.some((d) => d.id === idCreata) ? [aperta.dashboard] : [];
  const vociCreate: VoceDashboard[] = [
    ...create.map((d) => ({ id: d.id, nome: d.name, chi: chiVede(d), prima: d.id === mia?.id, onPrima: d.is_owner ? cambiaPrima(d.id === mia?.id ? null : d.id) : undefined })),
    ...nonInElenco.map((d) => ({ id: d.id, nome: d.name, chi: chiVede(d), prima: false })),
  ];
  // Dal telefono la barra scorre: la scheda aperta si deve vedere.
  const barra = useRef<HTMLDivElement>(null);
  useEffect(() => { barra.current?.querySelector('[role="tab"][data-state="active"]')?.scrollIntoView?.({ inline: "center", block: "nearest" }); }, [corrente, schede.length]);
  const vaiA = (id: string) => navigate(SCHEDE.find((s) => s.id === id)?.url ?? urlCreata(id));

  return (
    <div className="eic-workspace">
      {conTestata && (isMobile ? (
        <div className="mb-3"><TestataScheda titolo={t("Cruscotto")} icona={Gauge} altre={inModifica || aree.size === 0 ? undefined : [
          ...(puoModificare ? [{ etichetta: t("Modifica"), icona: Pencil, onSelect: () => setIndirizzo((x) => { x.set("modifica", "1"); return x; }) }] : []),
          ...(scrivania ? [] : [{ etichetta: t("Aggiorna i dati"), icona: RefreshCw, onSelect: (): void => { void queryClient.refetchQueries({ type: "active" }); } }]),
          ...(idCreata && puoModificare ? [{ etichetta: t("Elimina"), icona: Trash2, onSelect: () => setDaEliminare(true) }] : []),
          ...altre.map((d) => ({ etichetta: d.name, icona: LayoutDashboard, onSelect: () => vaiA(d.id), gruppo: t("Altre dashboard") })),
        ]} /></div>
      ) : (
        <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="eic-workspace-icon eic-icona-pagina"><Gauge aria-hidden="true" className="size-5" /></span>
            <div className="min-w-0">
              <h1 className="text-xl font-bold leading-tight tracking-tight max-sm:text-lg">{t("Cruscotto")}</h1>
              {!inModifica && aree.size > 0 && (
                <ElencoDashboard pronte={vociPronte} create={vociCreate} corrente={corrente} apri={vaiA} attesa={elenco.isLoading} errore={elenco.isError && !elenco.data} onRiprova={() => void elenco.refetch()} />
              )}
            </div>
          </div>
          {!inModifica && aree.size > 0 && (
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div ref={setPostoFiltri} className="contents" />
              {seguonoIlPeriodo(blocchi) && <SceltaPeriodo />}
              {puoModificare && (
                <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" aria-label={t("Modifica")} title={t("Modifica")} onClick={() => setIndirizzo((x) => { x.set("modifica", "1"); return x; })}>
                  <Pencil aria-hidden="true" className="h-3.5 w-3.5" /><span className="max-lg:hidden">{t("Modifica")}</span>
                </Button>
              )}
              {puoCreare && scrivania && (
                <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={() => setNuova(true)}>
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" />{t("Nuova")}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="icon" className="h-8 w-8" aria-label={t("Altro")}>
                    <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onSelect={() => void queryClient.refetchQueries({ type: "active" })}>
                    <RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />{t("Aggiorna i dati")}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => window.setTimeout(() => window.print(), 150)}>
                    <Printer aria-hidden="true" className="mr-2 h-4 w-4" />{t("Stampa / PDF")}
                  </DropdownMenuItem>
                  {idCreata && aperta?.version && puoCreare && scrivania && (
                    <DropdownMenuItem onSelect={() => void duplica()}><Copy aria-hidden="true" className="mr-2 h-4 w-4" />{t("Duplica")}</DropdownMenuItem>
                  )}
                  {idCreata && puoModificare && (
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => setDaEliminare(true)}><Trash2 aria-hidden="true" className="mr-2 h-4 w-4" />{t("Elimina")}</DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
        </header>
      ))}
      <Tabs value={corrente} onValueChange={vaiA} className="space-y-3">
        {conTestata && !inModifica && schede.length > 1 && (
          <div ref={barra} className="eic-barra-fissa print:hidden">
            <WorkspaceTabs label={t("Dashboard")} selected={corrente} items={schede} onCambia={vaiA} />
          </div>
        )}
        {isMobile && conTestata && !inModifica && aree.size > 0 && (
          <div className="riga-accanto flex items-center empty:hidden">
            <div ref={setPostoFiltri} className="contents" />
            {seguonoIlPeriodo(blocchi) && <SceltaPeriodo />}
          </div>
        )}
        <TabsContent value={corrente} className="mt-0">
          <PostoFiltri.Provider value={postoFiltri}>
            <Suspense fallback={<AttesaCruscotto />}>
              <Outlet />
            </Suspense>
          </PostoFiltri.Provider>
        </TabsContent>
      </Tabs>
      {nuova && <Suspense fallback={null}><NuovaDashboard aperta chiudi={() => setNuova(false)} /></Suspense>}
      <AlertDialog open={daEliminare} onOpenChange={setDaEliminare}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Eliminare «{nome}»?", { nome: aperta?.dashboard.name ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Sparisce per tutti quelli che la vedono. I dati restano dove sono.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (idCreata) elimina.mutate(idCreata); }}>{t("Elimina")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
