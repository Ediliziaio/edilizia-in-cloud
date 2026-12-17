import { useEffect, useState } from "react";
import { useQueryClient, useQuery, useMutation } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { parseAssignmentAmount } from "@/lib/orders/assignmentAmounts";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

type Invito = Pick<RichiestaDaLavorazioni,"id"|"commessa"|"righe"|"istruzioni"|"scadenza"|"attivita"> & {ordine:string;dal?:string;al?:string};
type Parametri = {p_ordine:string;p_id:string;p_prezzi:Record<string,number>};
const rpc = (args?:Parametri) => (supabase as unknown as {
  rpc(name:"portale_preventivi",args?:Parametri):PromiseLike<{data:unknown;error:{message:string}|null}>
}).rpc("portale_preventivi",args);

function Risposta({invito, aggiorna}:{invito:Invito; aggiorna:()=>void}) {
  const t=useT();
  const [campi,setCampi]=useState<Record<string,string>>({});
  const [conferma,setConferma]=useState(false);
  const prezzi:Record<string,number>={};
  let totale=0;
  for(const r of invito.righe){
    const prezzo=parseAssignmentAmount(campi[r.id]??"",2);
    if(prezzo && prezzo>0 && prezzo<1e9){
      prezzi[r.id]=prezzo;
      totale+=Math.round(prezzo*r.quantita*100);
    }
  }
  const invia=useMutation({
    retry:false,
    mutationFn:async()=>{
      const {data,error}=await rpc({p_ordine:invito.ordine,p_id:invito.id,p_prezzi:prezzi});
      if(error || data!==true) throw new Error(error?.message??t("Offerta non registrata."));
    },
    onSuccess:aggiorna,
  });
  return <details className="rounded-xl border bg-background p-3">
    <summary className="cursor-pointer font-semibold">{invito.commessa} · {invito.id.slice(0,8).toUpperCase()} {invito.scadenza && t("Entro {data}",{data:invito.scadenza})}</summary>
    <p className="my-2 text-sm">{invito.attivita} {invito.dal} {invito.al} {invito.istruzioni}</p>
    <p className="text-sm">{t("Inserisci i prezzi unitari in euro, IVA esclusa.")}</p>
    {invito.righe.map(r=><label key={r.id} className="grid grid-cols-[1fr_7rem] items-center gap-2 border-b py-3 text-sm">
      <span>{r.fase} · {r.descrizione}<small className="block">{r.quantita} {r.unita} · {invito.attivita || t(r.comprende==="fornitura_e_posa"?"Fornitura e posa":"Solo posa")}</small></span>
      <Input inputMode="decimal" disabled={invia.isPending || invia.isSuccess || conferma} value={campi[r.id]??""} onChange={e=>setCampi({...campi,[r.id]:e.target.value})}/>
    </label>)}
    <p className="py-2 font-semibold">{Object.keys(prezzi).length}/{invito.righe.length} · {formatCurrency(totale/100)}</p>
    {invia.isError && <p role="alert">{invia.error.message}</p>}
    {invia.isSuccess ? <p role="status">{t("Offerta inviata")}</p> : conferma ? <div className="flex flex-wrap gap-2">
      <Button variant="outline" disabled={invia.isPending} onClick={()=>setConferma(false)}>{t("Correggi")}</Button>
      <Button disabled={invia.isPending} onClick={()=>invia.mutate()}>{t("Conferma e invia offerta")}</Button>
    </div> : <Button disabled={Object.keys(prezzi).length!==invito.righe.length} onClick={()=>setConferma(true)}>{t("Rivedi offerta")}</Button>}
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
    {esito && <p role="status">{t("Offerta inviata")} · {esito}</p>}
    {q.isError && <Button variant="outline" onClick={()=>void q.refetch()}>{t("Riprova a caricare le richieste")}</Button>}
    {!!q.data?.length && <h2 className="font-semibold">{t("Richieste di preventivo")} · {q.data.length}</h2>}
    {q.data?.map(r=><Risposta key={r.ordine+r.id} invito={r} aggiorna={()=>{setEsito(r.id.slice(0,8).toUpperCase());void q.refetch();}}/>)}
  </section>;
}
