import { useEffect, useState } from "react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { ModuloPrezziDitta } from "@/components/subappaltatori/ModuloPrezziDitta";
import type { RichiestaPerDitta, RispostaDitta } from "@/lib/subappaltatori/rispostaDitta";

/** `parziali`: il database accetta offerte incomplete e il rifiuto. */
type Invito = RichiestaPerDitta & {ordine:string;parziali?:boolean;rifiutata?:boolean};
type Parametri = {p_ordine:string;p_id:string;p_prezzi:RispostaDitta|Record<string,number>};
const rpc = (args?:Parametri) => (supabase as unknown as {
  rpc(name:"portale_preventivi",args?:Parametri):PromiseLike<{data:unknown;error:{message:string}|null}>
}).rpc("portale_preventivi",args);

function Risposta({invito, aggiorna}:{invito:Invito; aggiorna:(testo:string)=>void}) {
  const t=useT();
  const parziali=invito.parziali===true;
  const invia=async(risposta:RispostaDitta)=>{
    const p_prezzi=parziali || "rifiuto" in risposta ? risposta : risposta.prezzi;
    const {data,error}=await rpc({p_ordine:invito.ordine,p_id:invito.id,p_prezzi});
    if(error || data!==true) throw new Error(error?.message??t("Offerta non registrata."));
    aggiorna("rifiuto" in risposta ? t("Risposta inviata") : t("Offerta inviata"));
  };
  return <details className="rounded-xl border bg-background p-3">
    <summary className="cursor-pointer font-semibold">{invito.commessa} · {invito.id.slice(0,8).toUpperCase()} {invito.scadenza && t("Entro {data}",{data:invito.scadenza})}{invito.rifiutata && ` · ${t("Non partecipo")}`}</summary>
    <p className="my-2 text-sm">{invito.attivita} {invito.dal} {invito.al} {invito.istruzioni}</p>
    <ModuloPrezziDitta richiesta={invito} parziali={parziali} invia={invia} />
  </details>;
}

export function PreventiviDitta({utente}:{utente:string}) {
  const t=useT();
  const [esito,setEsito]=useState("");
  const client=useQueryClient();
  useEffect(()=>{
    if(!utente || typeof supabase.channel!=="function")return;
    const aggiorna=()=>{void client.invalidateQueries({queryKey:["portale-preventivi",utente]});};
    const canale=supabase.channel(`preventivi-ditta:${utente}`)
      .on("postgres_changes",{event:"*",schema:"public",table:"preventivi_segnali",filter:`destinatario=eq.${utente}`},aggiorna)
      .subscribe(stato=>{if(stato==="SUBSCRIBED")aggiorna();});
    return ()=>{void supabase.removeChannel(canale);};
  },[utente,client]);
  const q=useQuery({queryKey:["portale-preventivi",utente],enabled:!!utente,refetchInterval:15000,retry:false,
    queryFn:async()=>{const {data,error}=await rpc();if(error)throw new Error(error.message);if(!Array.isArray(data) || data.some(x=>!Array.isArray(x?.righe)))throw new Error("Risposta non valida");return data as Invito[];}});
  return <section className="space-y-2">
    {esito && <p role="status">{esito}</p>}
    {q.isError && <Button variant="outline" onClick={()=>void q.refetch()}>{t("Riprova a caricare le richieste")}</Button>}
    {!!q.data?.length && <h2 className="font-semibold">{t("Richieste di preventivo")} · {q.data.length}</h2>}
    {q.data?.map(r=><Risposta key={r.ordine+r.id} invito={r} aggiorna={testo=>{setEsito(`${testo} · ${r.id.slice(0,8).toUpperCase()}`);void q.refetch();}}/>)}
  </section>;
}
