import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {formatCurrency} from "@/lib/formatters";

type Movimento={id:string;counterparty_name:string;reference:string|null;description:string|null;importo:number;booking_date:string};
type Quota={fattura:string;quota:number;residuo:number;ricevuta:string};
export function RipartoBancaDemo({azienda}:{azienda:string}){
 const qc=useQueryClient();
 const [aperto,apri]=useState(false);
 const [tx,scegli]=useState("");
 const [righe,mostra]=useState<Quota[]>([]);
 const [busy,attendi]=useState(false);
 const [msg,esito]=useState("");
 const q=useQuery({enabled:aperto,queryKey:["bonifici-estere",azienda],refetchInterval:5000,queryFn:async()=>{
 const r=await supabase.rpc("estere_bonifici_aperti" as never,{p_company:azienda} as never);
 if(r.error)throw Error();
 return r.data as unknown as Movimento[];
 }});
 const movimento=q.data?.find(m=>m.id===tx);
 const presente=!!movimento;
 async function procedi(){
 attendi(true);esito("");
 try{
 const r=await supabase.rpc("estere_riparto_banca" as never,{p_tx:tx,p_anteprima:righe.length?righe:null} as never);
 if(r.error){
 const motivo=r.error.message;
 mostra([]);
 esito(/^(Numeri ambigui|Altri numeri da controllare|Possibile storno|Numero simile|Nessuna fattura|Importi da verificare|Scegliere la rata|Verificare il fornitore|Residuo non valido|Anteprima superata|Bonifico già utilizzato|Causale troppo lunga)/.test(motivo)
 ? motivo+". Nessuna registrazione. Controlla l’originale e la causale."
 : "Abbinamento sospeso. Verifica fornitore, fatture e saldo.");
 void q.refetch();return;
 }
 if(!righe.length)mostra(r.data as unknown as Quota[]);
 else{
 mostra([]);scegli("");esito("Bonifico riconciliato");
 await Promise.all(["bonifici-estere","originale-estero","saldo-estero","demo-fascicolo"].map(key=>qc.invalidateQueries({queryKey:[key,azienda]})));
 }
 }catch{mostra([]);esito("Riparto da verificare. Ricontrolla riferimenti, rate e saldo.");void q.refetch()}
 finally{attendi(false)}
 }
 return <details onToggle={e=>apri(e.currentTarget.open)} className="my-2 rounded border p-3 text-sm">
 <summary>Bonifici parziali e cumulativi · Demo</summary>
 <p>Ultimi 100 bonifici aperti in euro. Cerco i numeri delle fatture nel riferimento e nella causale dello stesso fornitore. Controlla le quote prima di confermare.</p>
 <select aria-label="Bonifico da ripartire" className="my-2 max-w-full rounded border p-2" value={tx} disabled={busy} onChange={ev=>{scegli(ev.target.value);mostra([]);esito("")}}>
 <option value="">Scegli bonifico</option>
 {q.data?.map(m=><option key={m.id} value={m.id}>{m.booking_date} · {m.counterparty_name} · {m.reference || m.description} · {formatCurrency(m.importo)}</option>)}</select>
 {movimento&&<div className="rounded bg-muted p-2 break-words"><strong>{movimento.counterparty_name} · {formatCurrency(movimento.importo)}</strong><p>Riferimento · {movimento.reference||"—"}</p><p>Causale · {movimento.description||"—"}</p></div>}
 {q.isError?<p role="alert">Bonifici non disponibili</p>:tx&&!presente?<p role="status">Movimento non più disponibile. Aggiorna la selezione.</p>:righe.map(r=><p key={r.ricevuta}>{r.fattura} · {formatCurrency(r.quota)} · Residuo dopo il pagamento {formatCurrency(r.residuo-r.quota)}</p>)}
 <button className="mx-3 text-primary disabled:opacity-50" type="button" disabled={!presente||busy||q.isError} onClick={procedi}>{righe.length?"Conferma riparto":"Anteprima riparto"}</button>
 <span role="status">{msg}</span></details>
}
