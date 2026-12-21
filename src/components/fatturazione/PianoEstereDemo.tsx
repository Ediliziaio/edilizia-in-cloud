import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";

const ruoli = [
 ["fornitore","Debiti verso fornitori","passivo"],
 ["banca","Banca","attivo"],
 ["commissioni","Commissioni","costo"],
 ["perdite","Perdite su cambi","costo"],
 ["utili","Utili su cambi","ricavo"],
];
type Piano = {versione:number;valido:boolean;conti:Record<string,string>;opzioni:{nome:string;id:string;natura:string}[]|null};

export function PianoEstereDemo({azienda}:{azienda:string}){
 const [bozza,modifica]=useState<Pick<Piano,"versione"|"conti">>();
 const [busy,attendi]=useState(false);
 const [errore,segnala]=useState(false);
 async function piano(dati?:typeof bozza){
  const res=await supabase.rpc("estere_conti" as never,{p_company:azienda,p_conti:dati?.conti??null,p_versione:dati?.versione??null} as never);
  const risultato = res.data as unknown as Piano | null;
  if(res.error||!risultato)throw Error();
  return risultato;
 }
 const q=useQuery({queryKey:["piano-estere",azienda],queryFn:()=>piano(),refetchInterval:5000,retry:false});
 const dati=q.data;
 if(!dati||q.isError)return <p>{q.isLoading?"Caricamento conti…":"Piano aziendale non disponibile"}</p>;
 const v=bozza??dati;
 const ids=ruoli.map(([key])=>v.conti[key]);
 const conflitto=v.versione!==dati.versione;
 async function salva(){
  attendi(true);
  try{await piano(bozza);modifica(undefined);segnala(false)}
  catch{segnala(true)}
  finally{await q.refetch();attendi(false)}
 }
 return <details className="border-t py-2">
  <summary>Conti aziendali · {dati.valido?"Configurati":"Da configurare"} · v{dati.versione}</summary>
  <div className="grid gap-2 my-3 sm:grid-cols-2">{ruoli.map(([key,label,natura])=>
   <label key={key}>{label}
    <select className="block border p-2 w-full" disabled={busy} value={v.conti[key]??""}
      onChange={ev=>modifica({versione:v.versione,conti:{...v.conti,[key]:ev.target.value}})}>
      <option value="">Scegli conto</option>
      {dati.opzioni?.filter(a=>a.natura===natura).map(a=><option key={a.id} value={a.id}>{a.nome}</option>)}
    </select>
   </label>)}</div>
  {conflitto&&<p role="alert">Un altro operatore ha aggiornato i conti. Ricarica il piano.</p>}
  {errore&&<p role="alert">Salvataggio non riuscito. Verifica i conti e la versione.</p>}
  <button type="button" className="text-primary mr-4" onClick={salva} disabled={busy||!bozza||conflitto||!ids.every(Boolean)||new Set(ids).size!==5}>Salva conti</button>
  <button type="button" disabled={busy} onClick={()=>{modifica(undefined);segnala(false);void q.refetch()}}>Ricarica piano</button>
 </details>
}
