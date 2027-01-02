import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { useEffect, useMemo, useState } from "react";
import { useIndirizzoCantiere, useMezziLavoro } from "@/hooks/useCantiereLogistica";
import { useWeatherForecast } from "@/hooks/useWeatherForecast";
import type { PhaseAssignment, PhaseMaterial } from "@/hooks/useOrderWorkPhases";
import type { FaseCrono } from "@/lib/orders/cronoprogramma";
import { scenarioCantiere, type Risorse, type Vincolo } from "@/lib/orders/scenarioCantiere";

const campo="w-full rounded-md border bg-background p-2 text-sm";
const data=(d:string)=>d.split("-").reverse().join("/");
type Props={dopo?:Record<string,string>;occupato:boolean;collega:(fase:string,dopo:string)=>void;suVincoli?:(v:Record<string,Vincolo>)=>void;orderId:string; fasi:FaseCrono[]; assegnazioni:PhaseAssignment[]; materiali:PhaseMaterial[]; oggi:string; lav:(d:string)=>boolean; mezzi:boolean};
export function ScenarioCantiere({dopo,occupato,collega,suVincoli,orderId,fasi,assegnazioni,materiali,oggi,lav,mezzi}:Props){
  const key="scenario-cantiere-v1-"+orderId;
  const [locali,set]=useState<Record<string,Vincolo>>(()=>{
    try{return JSON.parse(localStorage.getItem(key)??"{}")??{};}catch{return {};}
  });
  const vincoli=useMemo<Record<string,Vincolo>>(()=>Object.fromEntries(
    fasi.map(f=>[f.id,{...locali[f.id],dopo:dopo?.[f.id]??""}])
  ),[locali,dopo,fasi]);
  useEffect(()=>suVincoli?.(vincoli),[suVincoli,vincoli]);
  const [errore,segnala]=useState(false);
  const [meteo,attiva]=useState(false);
  const [soglia,scegli]=useState(5);
  const sito=useIndirizzoCantiere(orderId);
  const flotta=useMezziLavoro(mezzi?orderId:"");
  const coord=sito.data?.lat!=null && sito.data?.lng!=null;
  const tempo=useWeatherForecast(sito.data?.lat??0,sito.data?.lng??0,14,meteo&&coord);
  const disponibili=useMemo(()=>[
    ...(flotta.data?.sul_cantiere??[]),...(flotta.data?.con_le_persone??[]),
    ...(flotta.data?.montati??[]).map(x=>({...x,id:x.mezzo_id})),
  ].filter((m,i,el)=>el.findIndex(x=>x.id===m.id)===i),[flotta.data]);
  function cambia(id:string,patch:Vincolo){
    if(patch.dopo!==undefined && patch.dopo!==vincoli[id]?.dopo) collega(id,patch.dopo);
    if(Object.keys(patch).length===1 && patch.dopo!==undefined) return;
    const prossimi: Record<string, Vincolo> = {...locali,[id]:{...locali[id],...patch,dopo:undefined}};
    set(prossimi);
    try{localStorage.setItem(key,JSON.stringify(prossimi));segnala(false);}catch{segnala(true);}
  }
  const risorse=useMemo(()=>Object.fromEntries(fasi.map(f=>{
    const righe=materiali.filter(m=>m.phase_id===f.id);
    const squadra=assegnazioni.filter(a=>a.phase_id===f.id&&!a.executor_inactive).map(a=>a.employee_id??a.external_team_id).filter((x):x is string=>!!x);
    const mezzo=vincoli[f.id]?.mezzo;
    const r:Risorse={squadra,mancanti:righe.filter(m=>m.readiness==="da_ordinare").length,
      ordinati:righe.filter(m=>m.readiness==="ordinato").length,
      mezzoAltrove:!!mezzo&&(!disponibili.some(m=>m.id===mezzo)||!!flotta.data?.con_le_persone.some(m=>m.id===mezzo&&m.altrove))};
    return [f.id,r];
  })),[fasi,materiali,assegnazioni,vincoli,disponibili,flotta.data]);
  const bollettino=meteo&&coord&&!tempo.isPlaceholderData&&!tempo.isError?tempo.data:undefined;
  const risultato=useMemo(()=>scenarioCantiere(fasi,oggi,lav,vincoli,risorse,
    new Set([...bollettino??[]].filter(([,v])=>v.precip>=soglia).map(([d])=>d))),
    [fasi,oggi,lav,vincoli,risorse,bollettino,soglia]);
  const righe=[...risultato.values()];
  const bloccate=righe.filter(r=>!r.al).length;
  const fine=righe.map(r=>r.al).sort().at(-1);
  if(!righe.length)return null;
  return <details className="rounded-lg border bg-background px-3 py-2 text-sm">
    <summary className="cursor-pointer font-semibold">Simula la fine lavori · {bloccate?bloccate+" fasi da verificare":fine?data(fine):"Date da definire"}</summary>
    <p className="my-2 text-xs text-muted-foreground">Le precedenze sono condivise nella commessa. Le altre opzioni restano su questo dispositivo. Le date salvate restano invariate. Squadre e mezzi condivisi lavorano una fase alla volta, secondo l’ordine delle fasi e le precedenze.</p>
    {errore&&<p role="alert">Preferenze disponibili solo per questa visita.</p>}
    <div className="my-3 flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3">
      <label><input type="checkbox" checked={meteo} disabled={!coord} onChange={e=>attiva(e.target.checked)}/> Meteo del cantiere · Open-Meteo</label>
      {!coord?"Coordinate non disponibili":!meteo?"Precipitazioni escluse":!bollettino?tempo.isFetching?"Caricamento…":"Meteo non disponibile, escluso dalla stima":
        <div className="flex flex-wrap items-center gap-1">Sospendi le fasi esterne da
          <OfficeSelect label="Sospendi le fasi esterne da" value={String(soglia)} className="h-9 w-auto"
            onValueChange={v=>scegli(Number(v))} options={["1","5","10","20"].map(value=>({value,label:value}))}/>
          mm al giorno · solo nelle date coperte dal bollettino</div>}
    </div>
    {flotta.isError&&<p>Mezzi non disponibili</p>}
    {fasi.map(f=>{
      const r=risultato.get(f.id);if(!r)return null;
      const v=vincoli[f.id]??{};
      return <details key={f.id} className="border-t py-2">
        <summary className="cursor-pointer"><strong>{f.nome}</strong> · {r.al?data(r.dal)+" → "+data(r.al):"Fine da definire"} {r.scarto!=null&&r.scarto>0&&<b className="text-amber-700">+{r.scarto} giorni</b>}
          <span className="block pl-4 text-xs text-muted-foreground">{risorse[f.id].squadra.length} assegnazioni · {r.note.join(" · ")}</span></summary>
        <div className="my-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>Inizia dopo
            <OfficeSelect label="Inizia dopo" disabled={occupato} value={v.dopo || "nessuno"}
              onValueChange={id=>cambia(f.id,{dopo:id==="nessuno"?"":id})}
              options={[{value:"nessuno",label:"Nessun vincolo"},...fasi.filter(x=>x.id!==f.id).map(x=>({value:x.id,label:x.nome}))]}/>
          </div>
          {mezzi&&<div>Mezzo necessario
            <OfficeSelect label="Mezzo necessario" value={v.mezzo || "nessuno"}
              onValueChange={id=>cambia(f.id,{mezzo:id==="nessuno"?"":id})}
              options={[{value:"nessuno",label:"Nessun vincolo"},...disponibili.map(m=>({value:m.id,label:m.nome}))]}/>
          </div>}
          {([["squadraDal","Squadra disponibile dal"],["materialiDal","Materiali disponibili dal"],["mezzoDal","Mezzo disponibile dal"]] as const).map(([k,label])=>
            (mezzi||k!=="mezzoDal")&&<label key={k}>{label}<input type="date" className={campo} value={v[k]??""} onChange={e=>cambia(f.id,{[k]:e.target.value})}/></label>)}
          <label><input type="checkbox" checked={!!v.esterno} onChange={e=>cambia(f.id,{esterno:e.target.checked})}/> Lavoro esterno sensibile alla pioggia</label>
          <button type="button" disabled={occupato} className="underline" onClick={()=>cambia(f.id,{dopo:"",mezzo:"",esterno:false,squadraDal:"",materialiDal:"",mezzoDal:""})}>Azzera vincoli</button>
        </div>
      </details>;
    })}
  </details>;
}
