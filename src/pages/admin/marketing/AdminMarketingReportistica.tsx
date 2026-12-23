import { lazy, Suspense, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { BarChart3, Building2, Handshake, LayoutList, Loader2, Megaphone, RefreshCw, Users, Video } from "lucide-react";
import { AdminHeroHeader } from "@/components/admin/AdminHeroHeader";
import { AdminHubTabs } from "@/components/admin/AdminHubTabs";
import { PlatformCompanyProvider } from "@/components/admin/PlatformCompanyProvider";
import { confrontabile, nelPeriodo, numero, periodi, quante, quota, raggruppamenti, schemaReport, type Periodo, type Raggruppamento, type Report } from "@/components/admin/report-lead/dati";
import { ReportLead } from "@/components/admin/report-lead/ReportLead";
import { Filtro } from "@/components/admin/platform-health/Pezzi";
import { Abbonamenti } from "@/components/admin/report-vendita/Abbonamenti";
import {
  aperta, canoneDi, euro, ferma, gruppiAziende, gruppiVideo, inScadenza, nelPercorso, percorsi, presenza, quanteVideo, schemaVendita, TUTTI, type DatiReport, type GruppoAziende, type GruppoVideo,
} from "@/components/admin/report-vendita/dati";
import { Riepilogo } from "@/components/admin/report-vendita/Riepilogo";
import { Trattative } from "@/components/admin/report-vendita/Trattative";
import { Videochiamate } from "@/components/admin/report-vendita/Videochiamate";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminMarketing } from "@/hooks/useAdminMarketing";
import { supabase } from "@/integrations/supabase/client";
import { LISTE_IMPORTATE } from "@/lib/admin/dashboardCrm";
import { cn } from "@/lib/utils";

const ReportisticaPage = lazy(() => import("@/pages/azienda/ReportisticaPage"));

const sezioni = [
  { id: "riepilogo", label: "Riepilogo", icon: LayoutList },
  { id: "contatti", label: "Contatti", icon: Users },
  { id: "trattative", label: "Trattative", icon: Handshake },
  { id: "videochiamate", label: "Videochiamate", icon: Video },
  { id: "abbonamenti", label: "Prove e abbonamenti", icon: Building2 },
  { id: "vendite", label: "Vendite e pubblicità", icon: Megaphone },
] as const;
type Sezione = (typeof sezioni)[number]["id"];
const Attesa = () => <div role="status" aria-label="Caricamento" className="flex items-center justify-center py-20"><Loader2 aria-hidden="true" className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
/** Il valore scritto nell'indirizzo, se è uno di quelli ammessi. */
const scelto = <T extends string>(ammessi: Record<T, string>, valore: string | null, partenza: T) => (Object.keys(ammessi) as T[]).find((v) => v === valore) ?? partenza;
const opzioni = { staleTime: 300_000, refetchOnWindowFocus: false, retry: 1 } as const;

export default function AdminMarketingReportistica() {
  const { hasAccess, permLoading } = useAdminMarketing();
  const [params, setParams] = useSearchParams();
  const cache = useQueryClient();
  // «sezione» e non «vista»: «vista» lo usa già il pannello Oggi. I vecchi indirizzi («?tab=venditori») aprono ancora i report di vendita.
  const sezione: Sezione = params.has("tab") ? "vendite" : sezioni.find((s) => s.id === params.get("sezione"))?.id ?? "riepilogo";
  const periodo = scelto(periodi, params.get("periodo"), "90");
  const conLead = sezione !== "vendite", conVendita = conLead && sezione !== "contatti";

  const lead = useQuery({
    ...opzioni, enabled: hasAccess && conLead, queryKey: ["admin-report-lead"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_report_lead" as never, { p_liste: LISTE_IMPORTATE } as never).abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
      return schemaReport.parse(data);
    },
  });
  const vendita = useQuery({
    ...opzioni, enabled: hasAccess && conVendita, queryKey: ["admin-report-vendita"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_report_vendita" as never).abortSignal(AbortSignal.timeout(20_000));
      if (error) throw error;
      return schemaVendita.parse(data);
    },
  });

  if (permLoading) return <Attesa />;
  if (!hasAccess) return <div className="flex flex-col items-center justify-center py-20 text-center"><BarChart3 aria-hidden="true" className="mb-4 h-12 w-12 text-muted-foreground/40" /><h1 className="text-lg font-semibold text-muted-foreground">Accesso negato</h1></div>;

  /** Un valore vuoto (cioè quello di partenza) si toglie dall'indirizzo. */
  function scrivi(valori: Record<string, string>) {
    setParams((prima) => {
      const nuovi = new URLSearchParams(prima);
      for (const [nome, valore] of Object.entries(valori)) {
        if (valore) nuovi.set(nome, valore);
        else nuovi.delete(nome);
      }
      return nuovi;
    }, { replace: true });
  }
  const rileggi = () => {
    void cache.invalidateQueries({ queryKey: ["admin-report-lead"] });
    void cache.invalidateQueries({ queryKey: ["admin-report-vendita"] });
  };

  const { nomi, saas } = percorsi(lead.data?.persone ?? [], vendita.data);
  const percorso = params.get("percorso") === TUTTI ? TUTTI : nomi.find((n) => n === params.get("percorso")) ?? saas;
  const dentro = nelPercorso(percorso, saas);
  const dati: DatiReport | null = lead.data && vendita.data ? { lead: lead.data, vendita: vendita.data } : null;
  const letture = conVendita ? [lead, vendita] : [lead];
  const legge = letture.some((q) => q.isFetching);

  const filtroPeriodo = <Filtro label="Periodo" value={periodo} onChange={(v) => scrivi({ periodo: v === "90" ? "" : v })}>
    {(["30", "90", "365", "tutto"] as const).map((v) => <option key={v} value={v}>{periodi[v]}</option>)}
  </Filtro>;
  const filtroPercorso = nomi.length > 1 && <Filtro label="Percorso di vendita" value={percorso} onChange={(v) => scrivi({ percorso: v === saas ? "" : v })}>
    {nomi.map((n) => <option key={n} value={n}>{n}</option>)}<option value={TUTTI}>Tutti i percorsi</option>
  </Filtro>;
  const filtroPer = <T extends string>(voci: Record<T, string>, valore: T, partenza: T) => <Filtro label="Dividi per" value={valore} onChange={(v) => scrivi({ per: v === partenza ? "" : v })}>
    {(Object.entries(voci) as [T, string][]).map(([v, nome]) => <option key={v} value={v}>Per {nome.toLowerCase()}</option>)}
  </Filtro>;

  const comuni = { periodo, dentro, salvato: rileggi };
  function contenuto(d: DatiReport): ReactNode {
    if (sezione === "trattative") return <Trattative dati={d} {...comuni} percorso={percorso} filtri={<>{filtroPeriodo}{filtroPercorso}</>} />;
    if (sezione === "videochiamate") {
      const per = scelto<GruppoVideo>(gruppiVideo, params.get("per"), "settimana");
      return <Videochiamate dati={d} {...comuni} per={per} filtri={<>{filtroPeriodo}{filtroPer(gruppiVideo, per, "settimana")}{filtroPercorso}</>} />;
    }
    if (sezione === "abbonamenti") {
      const per = scelto<GruppoAziende>(gruppiAziende, params.get("per"), "mese");
      return <Abbonamenti dati={d} periodo={periodo} salvato={rileggi} per={per} filtri={<>{filtroPeriodo}{filtroPer(gruppiAziende, per, "mese")}</>} />;
    }
    return <Riepilogo dati={d} {...comuni} filtri={<>{filtroPeriodo}{filtroPercorso}</>} />;
  }

  return (
    <div className="mx-auto max-w-[1500px] space-y-3 p-3 pb-20 sm:p-5 md:pb-5">
      <AdminHeroHeader
        icon={BarChart3} title="Report" subtitle="Dal primo contatto all’abbonamento." compact
        numeri={sezione === "contatti" ? lead.data ? numeriContatti(lead.data, periodo, dentro) : [] : dati && conVendita ? numeriVendita(sezione, dati, periodo, dentro) : []}
        actions={conLead && <Button type="button" variant="outline" size="sm" aria-label="Aggiorna" disabled={legge} onClick={rileggi}>
          <RefreshCw aria-hidden="true" className={cn("h-4 w-4 sm:mr-1.5", legge && "animate-spin")} /><span className="max-sm:hidden">Aggiorna</span>
        </Button>}
      />
      {/* Cambiando sezione restano periodo e percorso; «dividi per» ha voci diverse in ognuna e riparte. */}
      <AdminHubTabs activeTab={sezione} tabs={[...sezioni]} ariaLabel="Sezioni del report" onChange={(v) => setParams((prima) => {
        const nuovi = new URLSearchParams();
        if (v !== "riepilogo") nuovi.set("sezione", v);
        if (v !== "vendite") for (const nome of ["periodo", "percorso"]) { const valore = prima.get(nome); if (valore) nuovi.set(nome, valore); }
        return nuovi;
      }, { replace: true })} />

      <section role="tabpanel" id={"hub-panel-" + sezione} aria-labelledby={"hub-tab-" + sezione} className="space-y-3">
        {sezione === "vendite" ? <>
          <p className="px-1 text-xs text-muted-foreground">Questi report leggono importo, venditore, preventivi e chiamate delle trattative: dove non sono compilati restano a zero.</p>
          <PlatformCompanyProvider><Suspense fallback={<Attesa />}><ReportisticaPage senzaTitolo /></Suspense></PlatformCompanyProvider>
        </> : sezione === "contatti" ? <ReportLead query={lead} {...comuni} per={scelto<Raggruppamento>(raggruppamenti, params.get("per"), "provenienza")} filtroPercorso={filtroPercorso} scrivi={scrivi} /> : <>
          {letture.some((q) => q.isError) && <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/40 bg-card p-3 text-sm">
            <span>{dati ? "Aggiornamento non riuscito. Sono visibili gli ultimi dati letti." : "Impossibile caricare il report."}</span>
            <Button type="button" size="sm" variant="outline" onClick={rileggi}>Riprova</Button>
          </div>}
          {dati ? contenuto(dati) : !letture.some((q) => q.isError) && <div role="status" aria-label="Caricamento del report" className="space-y-2 rounded-xl border bg-card p-4"><Skeleton className="h-10 w-full" /><Skeleton className="h-40 w-full" /></div>}
        </>}
      </section>
    </div>
  );
}

type Dentro = (percorso: string | null) => boolean;
function numeriVendita(sezione: Sezione, { lead, vendita }: DatiReport, periodo: Periodo, dentro: Dentro) {
  const video = nelPeriodo(vendita.videochiamate.filter((v) => dentro(v.percorso) && v.esito !== "futura"), (v) => v.giorno, periodo, vendita.al);
  const registrate = nelPeriodo(vendita.aziende, (a) => a.creata, periodo, vendita.al).length;
  const paganti = vendita.aziende.filter((a) => a.situazione === "pagante");
  const canone = canoneDi(vendita.aziende);
  const presenti = { nome: "Presenza alle demo", valore: presenza(video), spiega: numero(quanteVideo(video, "esito")) + " ancora senza esito." };
  const pagano = { nome: canone === null ? "Clienti paganti" : "Paganti · canone al mese", valore: numero(paganti.length) + (canone === null ? "" : " · " + euro(canone)), spiega: "Situazione di oggi, abbonamenti Stripe attivi." };
  if (sezione === "trattative") {
    const t = vendita.trattative.filter((x) => dentro(x.percorso));
    return [
      { nome: "Trattative aperte", valore: numero(t.filter(aperta).length) }, { nome: "Ferme", valore: numero(t.filter(ferma(vendita.al)).length) },
      { nome: "Nuove nel periodo", valore: numero(nelPeriodo(t, (x) => x.creata, periodo, vendita.al).length), spiega: periodi[periodo] + "." }, { nome: "Vinte nel periodo", valore: numero(nelPeriodo(t.filter((x) => x.stato === "won" && x.chiusa), (x) => x.chiusa!, periodo, vendita.al).length) },
    ];
  }
  if (sezione === "videochiamate") return [
    { nome: "In agenda", valore: numero(video.length), spiega: periodi[periodo] + "." }, { nome: "Fatte", valore: numero(quanteVideo(video, "fatte")) }, presenti, { nome: "Senza esito", valore: numero(quanteVideo(video, "esito")) },
  ];
  if (sezione === "abbonamenti") return [
    { nome: "Registrate", valore: numero(registrate), spiega: periodi[periodo] + "." }, { nome: "In prova oggi", valore: numero(vendita.aziende.filter((a) => a.situazione === "prova").length) },
    { nome: "Scadono a giorni", valore: numero(vendita.aziende.filter(inScadenza(vendita.al)).length), spiega: "Prove che finiscono entro 7 giorni." }, pagano,
  ];
  return [
    { nome: "Persone arrivate", valore: numero(nelPeriodo(lead.persone.filter((p) => dentro(p.pipeline)), (p) => p.arrivo, periodo, lead.al).length), spiega: periodi[periodo] + "." },
    presenti, { nome: "Aziende registrate", valore: numero(registrate) }, pagano,
  ];
}

function numeriContatti(dati: Report, periodo: Periodo, dentro: Dentro) {
  const tutte = dati.persone.filter((p) => dentro(p.pipeline));
  const persone = nelPeriodo(tutte, (p) => p.arrivo, periodo, dati.al);
  const prima = nelPeriodo(tutte, (p) => p.arrivo, periodo, dati.al, 1).length;
  const variazione = prima > 0 && confrontabile(dati.persone, periodo, dati.al) ? Math.round((persone.length - prima) / prima * 100) : null;
  const [demo, registrate, paganti] = (["demo", "prove", "clienti"] as const).map((m) => quante(persone, m));
  return [
    {
      nome: "Persone arrivate", valore: numero(persone.length), spiega: periodi[periodo] + (variazione === null ? "." : ". Variazione sul periodo precedente."),
      variazione: variazione === null ? undefined : { testo: (variazione > 0 ? "+" : "") + variazione + "%", su: variazione >= 0 },
    },
    { nome: "Con demo", valore: numero(demo) + " · " + quota(demo, persone.length) },
    { nome: "Aziende registrate", valore: numero(registrate) + " · " + quota(registrate, persone.length) },
    { nome: "Clienti paganti", valore: numero(paganti) },
  ];
}
