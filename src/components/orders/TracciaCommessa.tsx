import { StoricoMisure } from "./StoricoMisure";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { percorsiPlanimetrie } from "@/lib/planimetrie/render/percorsi";

type Origine={pianta:string;versione:number;variante?:string;chiave?:string;chiavi?:string[];originale?:boolean;gruppo?:string};
type Riga={
  id:string;nome:string;quantita:number;unita:string|null;metodo:"confronto"|"computo"|"da_verificare";
  preventivo:string|null;computo:string|null;origine:Origine|null;misure:Origine[];movimenti:number;
  tavola?:{id:string;nome:string;revisione:string|null}|null;
  conteggi?:{id:string;versione:string|null;simbolo:string;quantita:string;locale:string|null;pagina:string|null;ruolo:string|null}[];
  cronologia?:{id:string;data:string;tipo:string;quantita:number;rientro:boolean}[];
  acquisti:{id:string;numero:string;stato:string;quantita:number;ricevuta:number|null;unita:string}[];
};

function Fonte({dato}:{dato:Origine}){
  const ambito=dato.variante?"progetto:"+dato.variante:"fatto";
  const url=percorsiPlanimetrie.pianta(encodeURIComponent(dato.pianta),undefined,ambito);
  return <div>
    <a className="underline" href={url+"&versione="+dato.versione}>Pianta · versione {dato.versione}</a>
    {dato.originale===false && " · corrispondenza dopo revisione"}
    <details className="break-all text-xs"><summary className="cursor-pointer">Riferimenti di misura</summary>
      {dato.gruppo} {dato.chiave??dato.chiavi?.join(", ")}
    </details>
  </div>;
}

export default function TracciaCommessa({ordine,azienda,utente,gestisci,modifica}:{modifica?:boolean;ordine:string;azienda:string;utente:string;gestisci?:()=>void}){
  const [aperto,apri]=useState(false);
  const [soloLacune,filtra]=useState(false);
  const query=useQuery({
    queryKey:["planimetria-traccia",azienda,utente,ordine],enabled:aperto,
    queryFn:async({signal})=>{
      const {data,error}=await supabase.rpc("planimetria_traccia_commessa",{p_commessa:ordine}).abortSignal(signal);
      if(error||!Array.isArray(data))throw new Error("Tracciabilità non disponibile.");
      return data as unknown as Riga[];
    },
  });
  const budget=useQuery({
    queryKey:["planimetria-budget-mancante",azienda,utente,ordine],enabled:aperto&&!!gestisci,
    queryFn:async({signal})=>{
      const {count,error}=await supabase.from("order_employees").select("id",{count:"exact",head:true})
        .eq("order_id",ordine).or("cost_preventivo.is.null,cost_preventivo.lte.0").abortSignal(signal);
      if(error||count===null)throw new Error("Budget non disponibile.");
      return count;
    },
  });
  const righe=query.data??[];
  const lacune=righe.filter(r=>!r.preventivo||(!r.origine&&!r.misure.length));
  return <details onToggle={e=>apri(e.currentTarget.open)} className="rounded-xl border bg-card p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Tracciabilità · dalla pianta agli acquisti</summary>
    {aperto&&<StoricoMisure key={ordine} modifica={modifica} righeOrdine={righe} ordine={ordine} azienda={azienda} utente={utente}/>}
    {aperto&&gestisci&&!budget.isFetching&&budget.isError&&<p role="status">Verifica del budget del personale non disponibile.</p>}
    {aperto&&gestisci&&!budget.isFetching&&!budget.isError&&!!budget.data&&<p className="my-3 rounded border border-amber-500 p-2">
      Assegnazioni senza costo previsto positivo · {budget.data}. Controlla ore e tariffe previste con il piano approvato. <button className="underline" onClick={gestisci}>Apri lavorazioni</button>
    </p>}
    {aperto && (query.isError?<p role="alert">Lettura non riuscita. <button className="underline" onClick={()=>void query.refetch()}>Riprova</button></p>:
      query.isFetching?<p role="status">Verifica dei collegamenti…</p>:
      !righe.length?<p>Nessuna riga di commessa visibile.</p>:<>
        <p className="my-2">{righe.length} righe · {lacune.length} senza preventivo o misura di origine. Il confronto storico richiede una sola corrispondenza per descrizione, quantità, unità, prezzo e costo.</p>
        <label><input type="checkbox" checked={soloLacune} onChange={e=>filtra(e.target.checked)}/> Solo collegamenti incompleti</label>
        <ul className="max-h-96 divide-y overflow-auto">
          {(soloLacune?lacune:righe).map(r=><li key={r.id} className="grid gap-2 py-3 md:grid-cols-3">
            <div className="break-words"><strong>{r.nome}</strong> · {r.quantita} {r.unita}
              {r.origine && <Fonte dato={r.origine}/>}
              {r.misure.map((m,i)=><Fonte key={i} dato={m}/>)}
              {r.tavola&&<p>Tavola · {r.tavola.nome} · revisione {r.tavola.revisione??"da verificare"}</p>}
              {r.conteggi?.map((c,i)=><details key={i}>
                <summary className="cursor-pointer">Conteggio {c.simbolo} · {c.quantita} {c.ruolo==="riscontro_precedente"?"(precedente)":""}</summary>
                {c.locale} · pagina {c.pagina??"—"} · versione {c.versione??"—"} · {c.id}
              </details>)}
              {!r.origine&&!r.misure.length && <p>Origine della misura da verificare</p>}
            </div>
            <div>{r.preventivo?<a className="underline" href={"/azienda/marketing/preventivi/"+r.preventivo+"/modifica"}>Preventivo · {r.metodo==="computo"?"voce di computo":"confronto storico"}</a>:"Preventivo non riconciliato"}
              {r.computo&&<p className="break-all text-xs">Voce {r.computo}</p>}
            </div>
            <div>{r.acquisti.map((a,i)=><div key={i}><a className="underline" href={"/azienda/ordini-acquisto/"+a.id}>{a.numero}</a> · {a.stato} · ricevuti {a.ricevuta??"—"} / {a.quantita} {a.unita}</div>)}
              {!r.acquisti.length && <p>Nessun acquisto collegato visibile</p>}
              {r.cronologia?.length?<details>
                <summary className="cursor-pointer underline">Movimenti di magazzino · {r.movimenti}</summary>
                <ol>{r.cronologia.map(m=><li key={m.id} className="my-1 border-l pl-2">
                  <time dateTime={m.data}>{new Date(m.data).toLocaleString("it-IT")}</time>
                  <p>{m.rientro?"Rientro":m.tipo} · {m.quantita}</p>
                </li>)}</ol>
              </details>:<p>Movimenti di magazzino · {r.movimenti}</p>}
            </div>
          </li>)}
        </ul>
      </>)}
  </details>;
}
