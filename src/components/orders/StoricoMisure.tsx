import { UniformSelect } from "@/components/ui/uniform-select";
import {useState} from "react";
import {useMutation,useQuery} from "@tanstack/react-query";
import {supabase} from "@/integrations/supabase/client";
import {confrontoMisure} from "@/lib/planimetrie/storicoMisure";
import {percorsiPlanimetrie} from "@/lib/planimetrie/render/percorsi";
import {scaricaBlob} from "./generali/vendita/scarica";

type Contesto={ordine:string;azienda:string;utente:string;modifica?:boolean;righeOrdine:{id:string;nome:string}[]};
function Registro({id,ordine,azienda,utente,righeOrdine,modifica,versione,misure}:{id:string;versione:number;misure:ReturnType<typeof confrontoMisure>}&Contesto){
  const [riga,seleziona]=useState(""),[chiave,scegli]=useState(""),[nota,scrivi]=useState(""),[esito,imposta]=useState("");
  const q=useQuery({queryKey:["riscontri-storici",azienda,utente,ordine,id],queryFn:async({signal})=>{
    const {data,error}=await supabase.from("planimetria_riscontri_storici").select("*").eq("company_id",azienda)
      .eq("order_id",ordine).eq("planimetria_id",id).order("creato",{ascending:false}).limit(1000).abortSignal(signal);
    if(error)throw error;
    return data;
  }});
  const salva=useMutation({mutationFn:async()=>{
    const {error}=await supabase.from("planimetria_riscontri_storici").insert({company_id:azienda,order_id:ordine,riga_id:riga,
      planimetria_id:id,versione,chiave,motivazione:nota.trim(),confermato:esito==="conferma"});
    if(error)throw error;
  },onSuccess:async()=>{scrivi("");imposta("");await q.refetch();}});
  if(q.isError)return <p role="alert">Registro non disponibile. <button type="button" onClick={()=>void q.refetch()}>Riprova</button></p>;
  if(q.isPending)return <p role="status">Lettura registro…</p>;
  return <details className="rounded border p-2">
    <summary className="cursor-pointer">Registro verifiche manuali · {q.data.length}</summary>
    <p>Le verifiche restano in cronologia. Una rettifica richiede una nuova registrazione. Le quantità e i prezzi originali restano invariati.</p>
    {modifica&&<fieldset disabled={salva.isPending} className="my-2 grid min-w-0 gap-2">
      <legend>Verifica una misura della versione {versione}</legend>
      <UniformSelect aria-label="Riga della commessa" className="min-w-0 rounded border bg-background p-2" value={riga} onChange={e=>seleziona(e.target.value)}>
        <option value="">Scegli una riga di commessa</option>
        {righeOrdine.map((r,i)=><option key={r.id} value={r.id}>{i+1} · {r.nome}</option>)}
      </UniformSelect>
      <UniformSelect aria-label="Misura da verificare" className="min-w-0 rounded border bg-background p-2" value={chiave} onChange={e=>scegli(e.target.value)}>
        <option value="">Scegli la misura</option>
        {misure.map(m=>m.aOggi&&<option key={m.chiave} value={m.chiave}>{m.aOggi.descrizione} · {numero(m.aOggi.valore)} {m.aOggi.unita} · {m.chiave}</option>)}
      </UniformSelect>
      <UniformSelect aria-label="Esito verifica" className="rounded border bg-background p-2" value={esito} onChange={e=>imposta(e.target.value)}>
        <option value="">Scegli l’esito</option><option value="conferma">Confermo il riferimento</option><option value="escludi">Escludo il riferimento</option>
      </UniformSelect>
      <textarea aria-label="Documento e motivazione" placeholder="Indica documento e motivazione, almeno 8 caratteri" className="rounded border bg-background p-2" maxLength={500} value={nota} onChange={e=>scrivi(e.target.value)}/>
      <button type="button" className="rounded bg-primary p-2 text-primary-foreground disabled:opacity-50" onClick={()=>salva.mutate()}
        disabled={!righeOrdine.some(r=>r.id===riga)||!misure.some(m=>m.chiave===chiave&&m.aOggi)||!esito||nota.trim().length<8}>Registra verifica</button>
      {salva.isError&&<p role="alert">Registrazione non riuscita. Controlla permessi e versione.</p>}
      {salva.isSuccess&&<p role="status">Verifica registrata.</p>}
    </fieldset>}
    {q.data.length===1000&&<p>Ultime 1.000 registrazioni.</p>}
    <ol className="max-h-60 divide-y overflow-auto">{q.data.map(v=><li key={v.id} className="break-words py-2">
      <strong>{v.confermato?"Confermato":"Escluso"} · v{v.versione} · {righeOrdine.find(r=>r.id===v.riga_id)?.nome??v.riga_id}</strong>
      <p>{v.chiave} · {v.motivazione}</p>
      <small>{new Date(v.creato).toLocaleString("it-IT")} · {v.autore===utente?"Tu":v.autore}</small>
    </li>)}</ol>
  </details>;
}
const numero=(n:number)=>n.toLocaleString("it-IT",{maximumFractionDigits:4});
function Revisioni({id,ordine,azienda,utente,modifica,righeOrdine}:{id:string}&Contesto){
  const [inizio,da]=useState(0),[fine,a]=useState(0),[cerca,filtra]=useState(""),[tutte,mostra]=useState(false);
  const chiave=["storico-misure",azienda,utente,ordine,id];
  const versioni=useQuery({queryKey:chiave,queryFn:async({signal})=>{
    const {data,error}=await supabase.from("planimetrie_versioni").select("numero,created_at")
      .eq("company_id",azienda).eq("planimetria_id",id).order("numero",{ascending:false}).limit(1000).abortSignal(signal);
    if(error)throw error;
    return data;
  }});
  const elenco=versioni.data??[];
  const v2=fine||elenco[0]?.numero,v1=inizio||elenco[1]?.numero||v2;
  const confronto=useQuery({queryKey:[...chiave,v1,v2],enabled:!!v1&&!!v2&&v1<=v2,queryFn:async({signal})=>{
    const {data,error}=await supabase.from("planimetrie_versioni").select("numero,quantita,created_at")
      .eq("company_id",azienda).eq("planimetria_id",id).in("numero",[v1,v2]).abortSignal(signal);
    if(error)throw error;
    const prima=data.find(v=>v.numero===v1),dopo=data.find(v=>v.numero===v2);
    return confrontoMisure(prima?.quantita,dopo?.quantita);
  }});
  const righe=confronto.data??[];
  const visibili=righe.filter(r=>(tutte||v1===v2||r.stato!=="Invariata")&&
    [r.chiave,r.da?.descrizione,r.aOggi?.descrizione].join(" ").toLowerCase().includes(cerca.trim().toLowerCase()));
  function selettore(label:string,v:number,cambia:(n:number)=>void){
    return <label className="flex flex-wrap items-center gap-2">{label}
      <UniformSelect className="rounded border bg-background p-1" value={v} onChange={e=>cambia(Number(e.target.value))}>
        {elenco.map(r=><option key={r.numero} value={r.numero}>v{r.numero} · {new Date(r.created_at).toLocaleString("it-IT")}</option>)}
      </UniformSelect>
      <a className="underline" href={percorsiPlanimetrie.pianta(id,undefined,"fatto")+"&versione="+v}>Apri v{v}</a>
    </label>;
  }
  if(versioni.isPending)return <p role="status">Lettura versioni…</p>;
  if(versioni.isError||!elenco.length)return <p role="status">Versioni non disponibili.</p>;
  return <div className="space-y-2 py-2">
    {selettore("Da",v1,da)}{selettore("A",v2,a)}
    {elenco.length===1000&&<p>Sono elencate le ultime 1.000 versioni.</p>}
    {v1>v2?<p role="alert">La prima versione deve precedere la seconda.</p>:confronto.isPending?<p role="status">Lettura misure…</p>:
      confronto.isError?<p role="alert">Quantità non disponibili per queste versioni. <button type="button" className="underline" onClick={()=>void confronto.refetch()}>Riprova</button></p>:<>
      <Registro key={id+"-"+v2} id={id} ordine={ordine} azienda={azienda} utente={utente} modifica={modifica} righeOrdine={righeOrdine} versione={v2} misure={righe}/>
      <input aria-label="Cerca misura" placeholder="Cerca misura" className="max-w-full rounded border bg-background p-2" value={cerca} onChange={e=>filtra(e.target.value)}/>
      {v1!==v2&&<label className="block"><input type="checkbox" checked={tutte} onChange={e=>mostra(e.target.checked)}/> Includi misure invariate</label>}
      <p role="status">{visibili.length} misure visibili su {righe.length}</p>
      <ul className="max-h-64 divide-y overflow-auto">{visibili.slice(0,200).map(r=><li key={r.chiave} className="break-words py-2">
        <strong>{r.aOggi?.descrizione??r.da?.descrizione}</strong> · {r.stato}
        <p>{[r.da,r.aOggi].map(m=>m?numero(m.valore)+" "+m.unita+" ("+m.origine+")":"assente").join(" → ")}
          {r.delta!==null&&r.delta!==0&&" · Δ "+numero(r.delta)+" "+r.da?.unita}</p>
        <small>{r.chiave}</small>
      </li>)}</ul>
      {visibili.length>200&&<p>Prime 200 misure. Restringi la ricerca o scarica il confronto completo.</p>}
      <button type="button" className="underline" onClick={()=>scaricaBlob(new Blob([JSON.stringify({ordine,pianta:id,da:v1,a:v2,misure:righe},null,2)],{type:"application/json"}),"misure-"+id+"-"+v1+"-"+v2+".json")}>Scarica confronto completo · JSON</button>
    </>}
  </div>;
}

export function StoricoMisure(props:Contesto){
  const {ordine,azienda,utente}=props;
  const [aperto,apri]=useState(false),[scelta,scegli]=useState("");
  const q=useQuery({queryKey:["storico-piante",ordine,azienda,utente],enabled:aperto,queryFn:async({signal})=>{
    const {data,error}=await supabase.from("planimetrie").select("id,titolo").eq("company_id",azienda)
      .eq("order_id",ordine).is("deleted_at",null).order("updated_at",{ascending:false}).abortSignal(signal);
    if(error)throw error;
    return data;
  }});
  const piante=q.data??[],id=piante.find(p=>p.id===scelta)?.id??piante[0]?.id;
  return <details className="my-3 rounded-lg border p-3" onToggle={e=>apri(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">Storico misure della commessa</summary>
    {aperto&&(q.isPending?<p role="status">Lettura piante…</p>:q.isError?<p role="alert">Storico non disponibile.</p>:!id?<p>Nessuna pianta collegata direttamente alla commessa.</p>:<>
      <p className="my-2">Il confronto descrive l’intera pianta. Le righe a corpo senza riferimenti restano da verificare.</p>
      <UniformSelect aria-label="Pianta collegata" className="mb-2 max-w-full rounded border bg-background p-1" value={id} onChange={e=>scegli(e.target.value)}>
        {piante.map(p=><option key={p.id} value={p.id}>{p.titolo}</option>)}
      </UniformSelect>
      <Revisioni key={id} id={id} {...props}/>
    </>)}
  </details>;
}
