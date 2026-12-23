import { useEffect } from "react";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Activity, AlertTriangle, Bot, Clock, Gauge, Mail, RefreshCw, Timer } from "lucide-react";
import { AdminHeroHeader } from "@/components/admin/AdminHeroHeader";
import { AdminHubTabs } from "@/components/admin/AdminHubTabs";
import { RenderAiChiavi } from "@/components/admin/RenderAiChiavi";
import { ErroriRecenti, FunzioniMisurate, InviiEmail, JobPianificati } from "@/components/admin/platform-health/HealthLists";
import { Panoramica } from "@/components/admin/platform-health/Panoramica";
import { PersoneSenzaEmail } from "@/components/admin/platform-health/PersoneSenzaEmail";
import { Prestazioni } from "@/components/admin/platform-health/Prestazioni";
import { dataSalute, prestazioniKey, segnalazioniKey, soloFunzioni, statiJob, type Salute } from "@/components/admin/platform-health/data";
import { riepilogoEmail } from "@/components/admin/platform-health/email";
import { trovaProblemi, type Destinazione } from "@/components/admin/platform-health/problemi";
import { useAllarmiAi, useInviiEmail, useSchermateInErrore, useSegnalazioni } from "@/components/admin/platform-health/queries";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export { ErroriRecenti } from "@/components/admin/platform-health/HealthLists";

const sezioni = [
  { id: "panoramica", label: "Panoramica", icon: Activity },
  { id: "segnalazioni", label: "Segnalazioni", icon: AlertTriangle },
  { id: "email", label: "Email", icon: Mail },
  { id: "job", label: "Lavori automatici", icon: Clock },
  { id: "funzioni", label: "Funzioni", icon: Gauge },
  { id: "prestazioni", label: "Velocità", icon: Timer },
  { id: "diagnostica", label: "AI", icon: Bot },
] as const;
type Sezione = typeof sezioni[number]["id"];

export default function PlatformHealthPage() {
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { data, isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["admin-platform-health"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_platform_health");
      if (error) throw error;
      const salute = data as unknown as Salute | null;
      if (!salute?.riepilogo || !Array.isArray(salute.job) || !Array.isArray(salute.job_falliti) || !Array.isArray(salute.funzioni)) {
        throw new Error("Verifica della piattaforma incompleta");
      }
      return salute;
    },
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const fetchingSegnalazioni = useIsFetching({ queryKey: segnalazioniKey });
  const fetchingPrestazioni = useIsFetching({ queryKey: prestazioniKey });
  const segnalazioni = useSegnalazioni();
  const schermate = useSchermateInErrore();
  const allarmi = useAllarmiAi();
  const email = useInviiEmail();
  const problemi = data ? trovaProblemi({ salute: data, segnalazioni: segnalazioni.data, schermate: schermate.data, allarmi: allarmi.data, email: email.data }) : [];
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
      return next;
    }, { replace: true });
  }

  function aggiorna() {
    void refetch();
    void queryClient.invalidateQueries({ queryKey: prestazioniKey });
    void queryClient.invalidateQueries({ queryKey: segnalazioniKey });
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 p-3 pb-20 sm:p-5 md:pb-5">
      <AdminHeroHeader
        icon={Activity}
        title="Salute piattaforma"
        compact
        actions={<>
          {data?.calcolato_il && (
            <span className="text-xs text-blue-50/85 max-sm:sr-only">Dati del {dataSalute(data.calcolato_il, "d MMM · HH:mm")}</span>
          )}
          <Button type="button" variant="outline" size="sm" aria-label="Aggiorna" disabled={isUpdating} onClick={aggiorna}>
            <RefreshCw aria-hidden="true" className={cn("h-4 w-4 sm:mr-1.5", isUpdating && "animate-spin")} /><span className="max-sm:hidden">Aggiorna</span>
          </Button>
        </>}
      />
      <AdminHubTabs activeTab={tab} onChange={(sezione) => vai({ tab: sezione })}
        tabs={sezioni.map((sezione) => {
          const aperti = sezione.id === "panoramica" ? problemi.filter((p) => p.gravita !== "da-osservare") : [];
          return { ...sezione, badge: aperti.length, badgeTone: aperti.some((p) => p.gravita === "urgente") ? "danger" as const : "warning" as const };
        })}
         ariaLabel="Sezioni salute piattaforma"  />

      {isError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
          <span>{data ? "Aggiornamento non riuscito. Sono visibili i dati dell’ultimo controllo disponibile." : "Impossibile caricare la panoramica della piattaforma."}</span>
          <Button type="button" size="sm" variant="outline" onClick={aggiorna}>Riprova</Button>
        </div>
      )}

      <section role="tabpanel" id={"hub-panel-" + tab} aria-labelledby={"hub-tab-" + tab}>
        {tab !== "segnalazioni" && tab !== "email" && tab !== "diagnostica" && tab !== "prestazioni" && isLoading && (
          <div role="status" aria-label="Caricamento della salute della piattaforma" className="space-y-3"><Skeleton className="h-36 w-full" /><Skeleton className="h-24 w-full" /></div>
        )}
        {tab === "prestazioni" && <Prestazioni />}
        {tab === "panoramica" && data && <Panoramica salute={data} problemi={problemi} vai={vai}
          email={email.data && riepilogoEmail(email.data)}
          inAttesa={segnalazioni.isLoading || schermate.isLoading || allarmi.isLoading || email.isLoading}
          incomplete={{ segnalazioni: segnalazioni.isError, schermate: schermate.isError, ai: allarmi.isError, email: email.isError || !!email.data?.incompleto }} />}
        {tab === "segnalazioni" && <ErroriRecenti key={filtro + cerca} filtroIniziale={filtro} ricercaIniziale={cerca} />}
        {tab === "email" && <div className="space-y-3"><InviiEmail /><PersoneSenzaEmail /></div>}
        {tab === "job" && data && <JobPianificati key={filtro} job={data.job} jobFalliti={data.job_falliti}
          riferimento={data.calcolato_il} filtroIniziale={filtro in statiJob ? filtro : "tutti"} />}
        {tab === "funzioni" && data && <FunzioniMisurate funzioni={soloFunzioni(data.funzioni)} riferimento={data.calcolato_il} />}
        <div hidden={tab !== "diagnostica"}><RenderAiChiavi /></div>
      </section>
    </div>
  );
}
