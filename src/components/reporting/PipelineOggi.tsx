import { forecastProbability, giorniChiusura } from "@/lib/reporting/commercialPerformanceReport";
import { richiamo, oraRoma } from "@/components/opportunities/regolePopup";
import { enrichCommercialOpportunities } from "@/lib/commercial/api";

import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { usePercorsoArea } from "@/hooks/useAreaNavigate";
import { differenceInCalendarDays, parseISO, format, subDays } from "date-fns";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { gruppiPipeline, ordinaPriorita, leggiReport, type RigaPipeline } from "@/lib/reporting/reportRows";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const Scheda = lazy(() => import("./SchedaReport"));
type Riga = RigaPipeline & { pipeline_id?: string; value_visible?: boolean; probability?:number|null; fase?:{win_probability:number|null}|null; name: string; contact_id: string | null };
const euro = new Intl.NumberFormat("it-IT", {style: "currency", currency: "EUR"});
const totale = (rows: Riga[]) => rows.some(r => r.value_visible === false) ? "—" : euro.format(rows.reduce((n,r) => n + Math.round(r.value * 100), 0) / 100);

export function usePipelineOggi(companyId?: string | null, pipelineId?: string | null, agentId?: string, team?: Set<string>, chiamate?: {operatore?:string}) {
  const { user, role, viewAsUserId } = useAuth();
  const permessi = usePermissions();
  const enabled = !!companyId && !!user && permessi.canViewMarketingOpportunities && !permessi.isLoading && !permessi.loadError;
  const query = useQuery({
    queryKey: ["pipeline-oggi", user?.id, role, viewAsUserId, companyId, pipelineId, agentId, chiamate?.operatore],
    enabled, staleTime: 60000,
    queryFn: async () => enrichCommercialOpportunities(await leggiReport<Riga>((da,a) => {
      let q = supabase.from("marketing_opportunities")
        .select("id,pipeline_id,name,contact_id,value,assigned_to,next_action,next_action_date,expected_close_date,last_activity_at,created_at,probability,fase:marketing_pipeline_stages!marketing_opportunities_stage_id_fkey(win_probability)")
        .eq("company_id", companyId!).eq("status","open").is("deleted_at", null);
      if (pipelineId) q = q.eq("pipeline_id",pipelineId);
      if (agentId) q = q.eq("assigned_to",agentId);
      if (chiamate?.operatore) q = q.eq("call_center_id",chiamate.operatore);
      return q.order("id").range(da,a);
    }),companyId!)
  });
  const oggi = new Date();
  const dati = enabled && query.data && !query.isError ? gruppiPipeline(query.data, format(oggi,"yyyy-MM-dd"),
    format(subDays(oggi,14),"yyyy-MM-dd"), agentId ? undefined : team) : null;
  if (dati && chiamate) {
    const [giorno,ora]=oraRoma(oggi.getTime());
    const telefonate=dati.tutte.filter(r=>richiamo(r.next_action ?? ""));
    const oraDi=(r:Riga)=>r.next_action?.split(" · ")[1]?.slice(0,5) ?? "";
    dati.gruppi={
      "Richiami scaduti":telefonate.filter(r=>r.next_action_date && (r.next_action_date < giorno || (r.next_action_date===giorno && !!oraDi(r) && oraDi(r)<ora))),
      "Oggi":telefonate.filter(r=>r.next_action_date===giorno && (!oraDi(r) || oraDi(r)>=ora)),
      "Prossimi":telefonate.filter(r=>r.next_action_date && r.next_action_date>giorno),
      "Senza data":telefonate.filter(r=>!r.next_action_date),
    };
  }
  return { silvio:permessi.canViewMarketingAiAgent, chiamate, azienda: permessi.canViewMarketingContacts ? companyId : undefined, enabled, dati, team: !!team && !agentId, retry: query.refetch, error: query.isError, contatti: permessi.canViewMarketingContacts };
}

function LinkContatto({ id, nome }: { id: string; nome: string }) {
  const percorso = usePercorsoArea();
  return <Link className="break-words underline" to={percorso("/azienda/marketing/contatti/"+id)}>{nome}</Link>;
}

export function PipelineOggi({ stato }: { stato: ReturnType<typeof usePipelineOggi> }) {
  const t = useT();
  const [apri, scheda] = useState("");
  const [filtroNome, cerca] = useState("");
  const [selezione, scegli] = useState("");
  const [limite, mostra] = useState(10);
  if (!stato.enabled) return null;
  if (stato.error) return <p role="alert">{t("Opportunità non disponibili.")} <button className="underline" onClick={() => void stato.retry()}>{t("Riprova")}</button></p>;
  if (!stato.dati) return <p role="status">{t("Caricamento opportunità…")}</p>;
  const { gruppi, senza, fuori, tutte } = stato.dati;
  const liste: Record<string,Riga[]> = { ...gruppi, "Senza venditore": senza, ...(stato.team ? {"Altri assegnatari": fuori} : {}) };
  if(!stato.chiamate) {
    for(const n of [7,15,30,60]) liste["Ferme da almeno "+n+" giorni"]=gruppi.Aperte.filter(r=>differenceInCalendarDays(new Date(),parseISO(r.last_activity_at || r.created_at))>=n);
    for(const n of [30,60,90]) liste["Entro "+n+" giorni"]=gruppi.Aperte.filter(r=>{const d=giorniChiusura(r.expected_close_date,new Date());return d!==null && d>=0 && d<=n;});
    liste["Senza chiusura prevista"]=gruppi.Aperte.filter(r=>!r.expected_close_date);
  }
  const elenco = ordinaPriorita((liste[selezione] ?? []).filter(r => [r.name,r.next_action].join(" ").toLowerCase().includes(filtroNome.trim().toLowerCase())), format(new Date(),"yyyy-MM-dd"));
  if(stato.chiamate) elenco.sort((a,b)=>[a.next_action_date,a.next_action].join(" ").localeCompare([b.next_action_date,b.next_action].join(" ")));
  const scelta = tutte.find(r => r.id === apri);
  function filtro(k: string) {
    return <button key={k} type="button" aria-pressed={k === selezione}
      onClick={() => { scegli(k === selezione ? "" : k); cerca(""); mostra(10); }}
      className="rounded-md border px-2 py-1.5 text-left hover:bg-muted aria-pressed:border-orange-200 dark:aria-pressed:border-orange-500/40 aria-pressed:bg-primary/10">
      {t(k)} <strong className="tabular-nums">{liste[k].length}</strong>
    </button>;
  }
  return <section className="space-y-3 rounded-xl border bg-card p-4 text-sm">
    {stato.chiamate ? <><strong>{t("Richiami delle trattative aperte")}</strong>
      <p className="text-xs text-muted-foreground">{t("Ora di Roma. Il filtro considera l’operatore della trattativa. L’incaricato del richiamo può essere diverso.")}</p>
      <div className="flex flex-wrap gap-2">{Object.keys(gruppi).map(filtro)}</div></> : <>
    <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{t("Opportunità aperte oggi")} · {gruppi.Aperte.length} · {totale(gruppi.Aperte)}</h3>
      <span className="text-xs text-muted-foreground">{t("Situazione attuale, indipendente dal periodo")}</span></div>
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-orange-50 p-3 text-orange-950 dark:bg-orange-950 dark:text-orange-50">
      <strong>{t("Da seguire")}</strong>
      {filtro("Priorità")}{filtro("Chiusura scaduta")}{filtro("Senza chiusura prevista")}
      {stato.silvio && <button className="ml-auto rounded-lg border border-orange-300 px-3 py-2 font-medium" onClick={()=>window.dispatchEvent(new CustomEvent("silvio:open-chat",{detail:{draft:[
        "Suggeriscimi tre azioni commerciali in ordine di priorità. Usa solo questi conteggi, che possono sovrapporsi.",
        "Aperte "+gruppi.Aperte.length, "Senza azione "+gruppi["Senza azione"].length,
        "Azioni scadute "+gruppi["Azioni scadute"].length, "Chiusure scadute "+gruppi["Chiusura scaduta"].length,
        "Senza venditore "+senza.length, "Ferme da oltre 14 giorni "+gruppi["Ferme da oltre 14 giorni"].length
      ].join(". ")}}))}>{t("Chiedi a Silvio")}</button>}
    </div>
    <div className="flex flex-wrap gap-2">{Object.keys(gruppi).slice(0,6).map(filtro)}</div>
    <div className="flex flex-wrap items-center gap-2 text-xs">{filtro("Ferme da oltre 14 giorni")}
      <span className="text-muted-foreground">{t("Priorità uniche per azioni senza data, scadute o trattative ferme. Le segnalazioni possono sovrapporsi.")}</span></div>
    <details><summary className="cursor-pointer text-xs font-medium">{t("Inattività e previsione a 30, 60 e 90 giorni")}</summary>
      <div className="my-2 flex flex-wrap gap-2 text-xs">{[7,15,30,60].map(n=>filtro("Ferme da almeno "+n+" giorni"))}</div>
      <p className="text-xs text-muted-foreground">{t("Le soglie di inattività si sovrappongono. La previsione pesa gli importi per probabilità ed esclude le chiusure scadute o senza data.")}</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">{[30,60,90].map(n=>{
        const key="Entro "+n+" giorni";
        const rows=liste[key];
        const atteso=rows.reduce((sum,r)=>sum+Math.round(r.value*100*forecastProbability({probability:r.probability,stage_win_probability:r.fase?.win_probability})),0);
        return <div key={n} className="rounded-lg bg-muted/50 p-2">{filtro(key)}<p className="mt-1 text-lg font-semibold">{rows.some(r=>r.value_visible===false)?"—":euro.format(atteso/100)}</p><span className="text-xs">{t("Valore aperto")} · {totale(rows)}</span></div>;
      })}</div>
    </details>
    <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-xs">
      {stato.team && <span>{t("Totale visibile")} {tutte.length} · {totale(tutte)} · {t("Team")} {gruppi.Aperte.length}</span>}
      {filtro("Senza venditore")}{stato.team && filtro("Altri assegnatari")}
    </div>
    </>}
    {selezione && liste[selezione] && <div aria-live="polite" className="border-t pt-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{t(selezione)} · {elenco.length} · {totale(elenco)}</strong>
        <input type="search" value={filtroNome} aria-label={t("Cerca opportunità o azione")} placeholder={t("Cerca opportunità o azione")} onChange={e=>{cerca(e.target.value);mostra(10);}} className="w-full rounded-md border bg-background px-3 py-2 sm:w-64" />
      </div>
      <p className="my-2 text-xs text-muted-foreground">{stato.chiamate ? t("In ordine di data e ora") : t("Prima le azioni scadute e quelle di oggi, poi le chiusure scadute. A parità di urgenza, prima il valore maggiore.")}</p>
      {elenco.slice(0,limite).map(r => <div key={r.id} className="grid gap-1 border-b py-2 sm:grid-cols-[1fr_1fr_auto_auto] items-center gap-x-3">
        {r.contact_id && stato.contatti ? <LinkContatto id={r.contact_id} nome={r.name} /> : <span>{r.name}</span>}
        <span className="break-words text-muted-foreground">{r.next_action || "—"} {r.next_action_date?.slice(0,10).split("-").reverse().join("/")}</span>
        <span>{r.value_visible === false ? "—" : euro.format(r.value)}</span>
        {stato.azienda && <button className="rounded-md border px-3 py-2 text-primary hover:bg-muted" onClick={()=>scheda(r.id)}>{t("Apri trattativa")}</button>}</div>)}
      {elenco.length > limite && <button className="mt-2 underline" onClick={() => mostra(limite+20)}>{t("Mostra altre")}</button>}
    </div>}
    {scelta && stato.azienda && <Suspense fallback={<p role="status">{t("Caricamento…")}</p>}>
      <Scheda key={scelta.id} azienda={stato.azienda} id={scelta.id} chiudi={()=>scheda("")}/>
    </Suspense>}
  </section>;
}
