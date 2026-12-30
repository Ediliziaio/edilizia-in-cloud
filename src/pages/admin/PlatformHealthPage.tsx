import { lazy, Suspense, useEffect } from "react";
import { useIsFetching, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Activity, AlertTriangle, Bot, Clock, Gauge, Mail, Plug, RefreshCw, Timer } from "lucide-react";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { RenderAiChiavi } from "@/components/admin/RenderAiChiavi";
import { ListaErrori, FunzioniMisurate, ListaInvii, JobPianificati } from "@/components/admin/platform-health/HealthLists";
import { Panoramica } from "@/components/admin/platform-health/Panoramica";
import { PersoneSenzaEmail } from "@/components/admin/platform-health/PersoneSenzaEmail";
import { Prestazioni } from "@/components/admin/platform-health/Prestazioni";
import { dataSalute, prestazioniKey, segnalazioniKey, soloFunzioni, statiJob } from "@/components/admin/platform-health/data";
import { riepilogoEmail } from "@/components/admin/platform-health/email";
import type { Destinazione } from "@/components/admin/platform-health/problemi";
import { useSalutePiattaforma } from "@/components/admin/platform-health/queries";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginaAzienda, PaginaIncorporata } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { cn } from "@/lib/utils";

export { ErroriRecenti } from "@/components/admin/platform-health/HealthLists";

const Continuita = lazy(() => import("@/components/admin/platform-health/Continuita"));
const ConnessioniPage = lazy(() => import("@/pages/admin/ConnessioniPage"));
const SyncLogs = lazy(() => import("@/pages/admin/SyncLogs"));
const AIHealthDashboard = lazy(() => import("@/components/admin/ai-monitor/AIHealthDashboard").then((m) => ({ default: m.AIHealthDashboard })));

/** Tutto quello che dice se un servizio funziona (26/12/2026): prima stava anche in Connessioni, Operazioni e AI. */
const TUTTE = [
  { id: "panoramica", label: "Panoramica", icon: Activity },
  { id: "segnalazioni", label: "Segnalazioni", icon: AlertTriangle },
  { id: "email", label: "Email", icon: Mail },
  { id: "job", label: "Lavori automatici", icon: Clock },
  { id: "funzioni", label: "Funzioni", icon: Gauge },
  { id: "prestazioni", label: "Velocità", icon: Timer },
  { id: "diagnostica", label: "AI", icon: Bot },
  { id: "continuita", label: "Continuità", icon: Activity, soloSuper: true },
  { id: "connessioni", label: "Connessioni", icon: Plug, soloSuper: true },
  { id: "sync", label: "Sincronizzazioni", icon: RefreshCw },
] as const;
type Sezione = typeof TUTTE[number]["id"];
/** Leggono dati loro e hanno il loro «Aggiorna». */
const PER_CONTO_LORO: readonly Sezione[] = ["connessioni", "sync"];

export default function PlatformHealthPage() {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { permissions } = useSuperAdminPermissions();
  const sezioni = TUTTE.filter((s) => !("soloSuper" in s) || permissions.super_admin);
  const { salute, letture, problemi, email, incomplete, nonLette, inAttesa } = useSalutePiattaforma();
  const { data, isLoading, isFetching, isError, refetch } = salute;
  const fetchingSegnalazioni = useIsFetching({ queryKey: segnalazioniKey });
  const fetchingPrestazioni = useIsFetching({ queryKey: prestazioniKey });
  const isUpdating = fetchingPrestazioni > 0 || isFetching || fetchingSegnalazioni > 0;
  const tab = sezioni.find((section) => section.id === params.get("tab"))?.id ?? "panoramica";
  const filtro = params.get("filtro") ?? "";
  const cerca = params.get("cerca") ?? "";

  // Da telefono le schede scorrono: arrivando da un «Vedi» quella aperta deve restare in vista.
  useEffect(() => {
    document.getElementById("hub-tab-" + tab)?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [tab]);

  function vai({ tab: sezione, filtro, cerca }: { tab: Sezione } & Omit<Destinazione, "tab">) {
    setParams((old) => {
      const next = new URLSearchParams(old);
      if (sezione === "panoramica") next.delete("tab");
      else next.set("tab", sezione);
      for (const [nome, valore] of [["filtro", filtro], ["cerca", cerca]] as const) {
        if (valore) next.set(nome, valore);
        else next.delete(nome);
      }
      next.delete("registro");
      return next;
    }, { replace: true });
  }

  function aggiorna() {
    void refetch();
    void queryClient.invalidateQueries({ queryKey: prestazioniKey });
    void queryClient.invalidateQueries({ queryKey: segnalazioniKey });
  }

  return (
    <PaginaAzienda titolo="Salute" icona={Activity}
      azioni={!PER_CONTO_LORO.includes(tab) && <>
        {data?.calcolato_il && <span className="text-xs text-muted-foreground max-sm:sr-only">Dati del {dataSalute(data.calcolato_il, "d MMM · HH:mm")}</span>}
        <BottoneAggiorna inCorso={isUpdating} onClick={aggiorna} />
      </>}
      schede={{
        label: "Sezioni salute piattaforma", scelta: tab, onCambia: (sezione) => vai({ tab: sezione as Sezione }), fitta: true,
        voci: sezioni.map((sezione) => {
          const aperti = sezione.id === "panoramica" ? problemi.filter((p) => p.gravita !== "da-osservare") : [];
          return { ...sezione, badge: aperti.length > 0 && <span className={cn("inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white", aperti.some((p) => p.gravita === "urgente") ? "bg-destructive" : "bg-orange-500")}>{aperti.length}</span> };
        }),
      }}>
      {isError && !PER_CONTO_LORO.includes(tab) && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
          <span>{data ? "Aggiornamento non riuscito. Sono visibili i dati dell’ultimo controllo disponibile." : "Impossibile caricare la panoramica della piattaforma."}</span>
          <Button type="button" size="sm" variant="outline" onClick={aggiorna}>Riprova</Button>
        </div>
      )}

      <TabsContent value={tab} className="mt-0 space-y-3">
        {(tab === "panoramica" || tab === "job" || tab === "funzioni") && isLoading && (
          <div role="status" aria-label="Caricamento della salute della piattaforma" className="space-y-3"><Skeleton className="h-36 w-full" /><Skeleton className="h-24 w-full" /></div>
        )}
        {tab === "prestazioni" && <Prestazioni />}
        {tab === "panoramica" && data && <Panoramica salute={data} problemi={problemi} vai={vai}
          email={email && riepilogoEmail(email)} inAttesa={inAttesa} incomplete={incomplete} nonLette={nonLette} />}
        {tab === "segnalazioni" && <ListaErrori piattaforma={letture.piattaforma} schermate={letture.schermate} key={filtro + cerca} filtroIniziale={filtro} ricercaIniziale={cerca} />}
        {tab === "email" && <div className="space-y-3"><ListaInvii invii={letture.invii} /><PersoneSenzaEmail /></div>}
        {tab === "job" && data && <JobPianificati key={filtro} job={data.job} jobFalliti={data.job_falliti}
          riferimento={data.calcolato_il} filtroIniziale={filtro in statiJob ? filtro : "tutti"} />}
        {tab === "funzioni" && data && <FunzioniMisurate funzioni={soloFunzioni(data.funzioni)} riferimento={data.calcolato_il} />}
        <div hidden={tab !== "diagnostica"}><RenderAiChiavi /></div>
        <Suspense fallback={<Skeleton className="h-48 w-full" />}>
          {tab === "diagnostica" && permissions.super_admin && <AIHealthDashboard />}
          {tab === "continuita" && permissions.super_admin && <Continuita salute={data} problemi={problemi} parziale={isError || inAttesa || nonLette.length > 0} />}
          {tab === "connessioni" && <PaginaIncorporata><ConnessioniPage /></PaginaIncorporata>}
          {tab === "sync" && <SyncLogs />}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}
