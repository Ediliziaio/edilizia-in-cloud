import {PianoEstereDemo} from "./PianoEstereDemo";
import {useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {formatCurrency as eur} from "@/lib/formatters";
import {cambioSaldo} from "@/lib/fatturazione/cambioSaldo";
import {OriginaleEstero} from "./OriginaleEstero";

type Stato={saldo:number|null;ritorni:number;movimenti:{id:string;data:string;importo:number;usato:boolean}[]|null};
function Cambio(){
 const [v,set]=useState(["","","","","0"]);
 const [a,b,c,d,e]=v.map(s=>/^\d+([.,]\d{1,2})?$/.test(s)?Math.round(Number(s.replace(",","."))*100):NaN);
 const r=cambioSaldo(a,b,c,d,e);
 return <details><summary>Simula differenza cambio</summary>
 <p>Usa i residui prima del bonifico e la stessa valuta per debito e quota. Nessuna scrittura contabile.</p>
 <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
 {["Residuo contabile €","Debito in valuta","Quota in valuta","Addebito con spese €","Commissioni €"].map((label,i)=><label key={label}>{label}<input className="block rounded border p-2 w-full" inputMode="decimal" value={v[i]} onChange={ev=>set(v.map((x,j)=>i===j?ev.target.value:x))}/></label>)}
 </div>
 <output>{r?("Quota storica "+eur(r.storico/100)+" · "+(r.differenza>0?"Perdita":r.differenza<0?"Utile":"Differenza")+" "+eur(Math.abs(r.differenza)/100)+" · Residuo "+eur(r.residuo/100)):"Verifica importi e quota, massimo due decimali."}</output></details>
}
export function FascicoloDemo({azienda,id,doc}:{azienda:string;id:string;doc:string}){
 const [open,toggle]=useState(false);
 const [busy,setBusy]=useState(false);
 const [errore,setErrore]=useState(false);
 const qc=useQueryClient();
 const fx=useQuery({queryKey:["demo-fx",azienda,id],enabled:open,refetchInterval:5000,retry:false,
 queryFn:async()=>{const r=await chiudi("leggi");return r.registrate}});
 async function chiudi(azione:string){
 const r=await supabase.rpc("estere_chiusura_demo" as never,{p_id:id,p_azione:azione} as never);
 if(r.error)throw Error();
 return r.data as unknown as {registrate:number};
 }
 async function provider(){
 const {data:d,error}=await supabase.from("documenti_fiscali").select("tipo,totale_documento,iva_totale").eq("company_id",azienda).eq("id",doc).eq("fattura_ricevuta_id",id).single();
 if(error||!d)throw Error();
 const tipo=({integrazione_servizi_estero:"TD17",integrazione_beni_ue:"TD18",integrazione_beni_extra_ue:"TD19"} as Record<string,string>)[d.tipo];
 if(!tipo)throw Error();
 const xml=`<Rientro><Documento>${doc}</Documento><Originale>${id}</Originale><Tipo>${tipo}</Tipo><Totale>${d.totale_documento}</Totale><IVA>${d.iva_totale}</IVA></Rientro>`;
 const r=await supabase.rpc("estere_provider_demo" as never,{p_id:id,p_doc:doc,p_protocollo:doc,p_xml:xml} as never);
 if(r.error||String(r.data)!=="RC")throw Error();
 }
 async function leggi(tx:string|null=null,documento:string|null=null){
 const r=await supabase.rpc("estere_fascicolo_demo" as never,{p_id:id,p_tx:tx,p_doc:documento} as never);
 const risultato = r.data as unknown as Stato | null;
  if(r.error||!risultato)throw Error();
 return risultato;
 }
 const q=useQuery({queryKey:["demo-fascicolo",azienda,id,doc],enabled:open,queryFn:()=>leggi(),refetchInterval:5000,retry:false});
 async function esegui(tx:string|null){
 setBusy(true);setErrore(false);
 try{
 if(tx==="abbina"||tx==="cambi")await chiudi(tx);
 else if(tx)await leggi(tx,null);
 else await provider();
 await fx.refetch();
 await Promise.all(["originale-estero","saldo-estero"].map(key=>qc.invalidateQueries({queryKey:[key,azienda]})));
 }catch{setErrore(true)}finally{await q.refetch();setBusy(false)}
 }
 if(!["localhost","127.0.0.1"].includes(location.hostname)||azienda!=="d3000000-0000-4000-a000-000000000001")return null;
 return <details className="mt-2 border-t pt-2 text-sm" onToggle={ev=>toggle(ev.currentTarget.open)}>
 <summary className="cursor-pointer font-semibold text-primary">Fascicolo e pagamenti</summary>
 {open&&<><OriginaleEstero azienda={azienda} ricevuta={id}/>
 <div className="rounded-lg bg-muted/40 space-y-3 p-3">
 <strong>Simulazione locale · Nessun invio</strong>
 {q.isError||errore?<p role="alert">Verifica il saldo e la rata prima di riprovare.</p>:null}
 {q.data&&!q.isError&&<>
 <div>{q.data.ritorni?"Rientro simulato collegato":<button type="button" className="text-primary" disabled={busy} onClick={()=>esegui(null)}>Simula rientro SdI</button>}</div>
 <b>Residuo demo {q.data.saldo==null?"da verificare":eur(q.data.saldo)}</b>
 {q.data.movimenti?.map(m=><div key={m.id} className="flex flex-wrap gap-3 justify-between border-t pt-2">
 <span>Bonifico · {m.data.split("-").reverse().join("/")}</span><b>{eur(m.importo)}</b>
 {m.usato?"Riconciliato":<button type="button" disabled={busy||m.importo>(q.data.saldo??0)} className="text-primary" onClick={()=>esegui(m.id)}>Riconcilia {eur(m.importo)}</button>}</div>)}
 {!q.data.movimenti?.length&&<p>Nessun bonifico demo associato.</p>}</>}
 {q.data?.movimenti?.some(m=>!m.usato)&&<button type="button" className="text-primary" disabled={busy} onClick={()=>esegui("abbina")}>Abbina automaticamente i bonifici</button>}
 <PianoEstereDemo key={azienda} azienda={azienda}/>
 <div className="border-t pt-2">Esercizio separato in valuta · Scritture di prova {fx.data??"—"}
 <button type="button" className="ml-3 text-primary" disabled={busy||fx.data==null} onClick={()=>esegui("cambi")}>Registra cambi demo in prima nota</button></div>
 <Cambio/></div></>}
 </details>
}
