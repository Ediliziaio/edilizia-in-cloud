import {useState} from "react";
import {supabase} from "@/integrations/supabase/client";
import {applicaDecisioni,chiaveLotto,daCondividere} from "@/lib/fatturazione/consegnaEstere";
import type {Riga} from "@/lib/fatturazione/verificaEstere";

type Props={company:string;rows:Riga[];importabili:Set<Riga>;aggiorna:(righe:Riga[])=>void; blocca:(v:boolean)=>void};
export function ConsegnaEstere({company,rows,importabili,aggiorna,blocca}:Props){
  const [versione,setVersione]=useState(0);
  const [avviso,setAvviso]=useState("");
  const [proposta,setProposta]=useState<{versione:number;decisioni:unknown;istante:string}|null>(null);
  const [busy,setBusy]=useState(false);
  async function esegui(salva:boolean){
    if(busy)return;
    setBusy(true);blocca(true);setProposta(null);
    try{
      const lotto=await chiaveLotto(rows);
      const db=supabase.from("estere_revisioni" as never);
      if(salva){
        const {error}=await db.insert({company_id:company,lotto,versione:versione+1,decisioni:daCondividere(rows)} as never);
        if(error){setAvviso(error.code==="23505"?"Un altro operatore ha già salvato. Controlla la revisione prima di continuare.":"Salvataggio da verificare. Controlla la revisione.");return}
        setVersione(versione+1);setAvviso("Revisione condivisa · "+(versione+1));
      }else{
        const {data,error}=await db.select("versione,decisioni,istante").eq("company_id",company).eq("lotto",lotto).order("versione",{ascending:false}).limit(1).maybeSingle();
        if(error)throw error;
        setProposta(data);setAvviso(data?"":"Nessuna revisione condivisa per questo lotto.");
      }
    }catch{setAvviso("Revisione non disponibile. I dati locali restano invariati.")}
    finally{setBusy(false);blocca(false)}
  }
  return <details className="rounded-lg border p-3 text-sm">
    <summary className="cursor-pointer font-medium">Passa la revisione a un collega</summary>
    <p>Apri lo stesso lotto nello stesso ordine. Si condividono solo le richieste di chiarimento, le esclusioni e le scelte di conservare un allegato. Ogni operatore verifica personalmente le fatture.</p>
    <fieldset disabled={busy} className="flex flex-wrap gap-4 py-2 text-primary">
      <button type="button" onClick={()=>void esegui(false)}>Controlla revisione</button>
      <button type="button" onClick={()=>void esegui(true)}>Condividi decisioni</button>
    </fieldset>
    <span role="status">{avviso}</span>
    {proposta&&<div>Revisione {proposta.versione} · {new Date(proposta.istante).toLocaleString("it-IT")}. Sostituirà le scelte locali sulle righe da verificare.
      <button type="button" className="ml-2 underline" onClick={()=>{
        try{aggiorna(applicaDecisioni(rows,proposta.decisioni,importabili));setVersione(proposta.versione);setAvviso("Revisione caricata")}
        catch{setAvviso("Lotto non compatibile")}
        setProposta(null)
      }}>Applica revisione</button>
    </div>}
  </details>;
}
