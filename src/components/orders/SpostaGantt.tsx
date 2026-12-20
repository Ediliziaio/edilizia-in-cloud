import { spostaSottofasi } from "@/lib/orders/spostaSottofasi";
import type { Sottofase } from "@/lib/orders/sottofasi";
import { durataDaDate, fineDaDurata } from "@/lib/orders/durataGantt";
import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { giorniTra, type FaseCrono } from "@/lib/orders/cronoprogramma";
import { spostaGantt, type CambioGantt } from "@/lib/orders/spostaGantt";
import type { Vincolo } from "@/lib/orders/scenarioCantiere";

const data = (d:string|null) => d ? d.split("-").reverse().join("/") : "—";

export function TrascinaFase({fase,left,width,giorni,proponi}:{
  fase:FaseCrono; left:number; width:number; giorni:number; proponi:(delta:number)=>void;
}){
  const gesto=useRef<{id:number; x:number; passo:number}|null>(null);
  const [offset,setOffset]=useState(0);
  const [scala,setScala]=useState(0);
  const annulla=()=>{ gesto.current=null; setOffset(0); };
  return <button type="button" className="absolute top-1 z-[2] h-7 min-w-2 touch-pan-y cursor-grab rounded hover:ring-2 hover:ring-blue-400 active:cursor-grabbing"
    aria-label={"Sposta "+fase.nome} title="Trascina per spostare o fai clic per scegliere i giorni"
    style={{left:left+"%",width:width+"%"}}
    onPointerDown={e=>{
      if(e.button!==0 || gesto.current) return;
      const passo=e.currentTarget.parentElement!.getBoundingClientRect().width/giorni;
      if(!passo) return;
      setScala(passo);
      e.currentTarget.setPointerCapture(e.pointerId);
      gesto.current={id:e.pointerId,x:e.clientX,passo};
    }}
    onPointerMove={e=>{
      const g=gesto.current;
      if(g?.id===e.pointerId) setOffset(Math.round((e.clientX-g.x)/g.passo));
    }}
    onPointerCancel={annulla} onLostPointerCapture={annulla}
    onPointerUp={e=>{
      const g=gesto.current;
      if(g?.id!==e.pointerId) return;
      annulla();
      proponi(Math.round((e.clientX-g.x)/g.passo));
    }}
    onClick={e=>{if(!e.detail) proponi(0);}}
    onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){
      e.preventDefault(); proponi(e.key==="ArrowLeft"?-1:1);
    }}}>
    {!!offset && <span className="pointer-events-none absolute inset-0 whitespace-nowrap rounded bg-blue-700/90 text-xs leading-7 text-white"
      style={{transform:"translateX("+offset*scala+"px)"}}>{offset>0?"+":""}{offset} gg</span>}
  </button>;
}

export function AnteprimaGantt({sottofasi,figlia,id,delta,fasi,lav,vincoli,salva,chiudi,scadenza}:{
  sottofasi?:ReadonlyMap<string,readonly Sottofase[]>; figlia?:boolean;
  id:string; delta:number; fasi:FaseCrono[]; lav:(d:string)=>boolean; vincoli:Record<string,Vincolo>;
  salva:(c:CambioGantt[])=>Promise<unknown>; chiudi:()=>void; scadenza?:string|null;
}){
  const fase=fasi.find(f=>f.id===id)!;
  const [dal,inizio]=useState(fase.previstoInizio??"");
  const [fineManuale,finePrevista]=useState(fase.previstoFine??"");
  const [numero,setNumero]=useState<string|null>(null);
  const al=numero===null?fineManuale:fineDaDurata(dal,Number(numero),lav);
  const durata=numero??durataDaDate(dal,al,lav);
  const esclusi=dal && al && durata ? giorniTra(dal,al)+1-Number(durata) : 0;
  const [giorni,setGiorni]=useState(String(delta));
  const [invio,setInvio]=useState(false);
  const [errore,setErrore]=useState("");
  let cambi:CambioGantt[]=[], motivo="";
  try {
    if(!delta && dal && al) cambi=spostaGantt(fasi,id,0,lav,vincoli,{dal,al});
    else if(giorni && Number(giorni)) cambi=spostaGantt(fasi,id,Number(giorni),lav,vincoli);
    cambi=cambi.map(c=>({...c,sotto:spostaSottofasi(c,sottofasi?.get(c.id)??[],lav)}));
  } catch(e){ cambi=[]; motivo=(e as Error).message; }
  const ultima=fasi.reduce((max,f)=>{
    const fine=cambi.find(c=>c.id===f.id)?.al??f.previstoFine??"";
    return fine>max?fine:max;
  },"");
  const oltre=ultima&&scadenza?giorniTra(scadenza,ultima):0;
  return <Dialog open onOpenChange={open=>{if(!open&&!invio) chiudi();}}>
    <DialogContent className="max-h-[85vh] overflow-y-auto">
      <DialogHeader><DialogTitle>{delta?"Sposta":"Pianifica"} {fase.nome}</DialogTitle>
        <DialogDescription>Le date previste si aggiornano anche in Lavorazioni. {figlia?"La fase si estende se necessario.":"Le sottofasi con date seguono la fase. Le date reali restano invariate."}</DialogDescription>
      </DialogHeader>
      {!delta ? <div className="grid gap-3 sm:grid-cols-[1fr_0.85fr_1fr]">
        <label className="text-sm">Inizio previsto
          <input type="date" disabled={invio} className="mt-1 block w-full rounded-md border p-2" value={dal} onChange={e=>{
            if(Number(durata)>0) setNumero(durata);
            inizio(e.target.value);
          }}/>
        </label>
        <label className="text-sm">Giorni lavorativi
          <input type="number" min={1} max={3651} step={1} disabled={invio} placeholder="Es. 5"
            className="mt-1 block w-full rounded-md border p-2" value={durata} onChange={e=>setNumero(e.target.value)}/>
        </label>
        <label className="text-sm">Fine prevista
          <input type="date" disabled={invio} min={dal} className="mt-1 block w-full rounded-md border p-2" value={al} onChange={e=>{setNumero(null);finePrevista(e.target.value);}}/>
        </label>
        {esclusi>0 && !motivo && <p aria-live="polite" className="sm:col-span-3 rounded-md bg-slate-50 p-2 text-xs">
          {giorniTra(dal,al)+1} giorni di calendario · {esclusi} {esclusi===1?"giorno escluso":"giorni esclusi"} per festività, chiusure o riposi
        </p>}
      </div> : <label className="text-sm">Giorni di calendario (+ o −)
        <input type="number" disabled={invio} className="ml-2 w-24 rounded border p-2" value={giorni} onChange={e=>setGiorni(e.target.value)}/>
      </label>}
      {!delta && (!dal||!al) ? <p className="text-sm text-muted-foreground">{dal && numero && !al ? "Inserisci una durata intera positiva entro dieci anni." : "Scegli l’inizio e inserisci la durata oppure la fine. Il primo giorno di lavoro è incluso."}</p> : motivo?<p role="alert">{motivo}</p>:!cambi.length?<p>Nessun cambiamento</p>:<>
        <ul className="divide-y">{cambi.map(c=>{
          const diff=c.fine?giorniTra(c.fine,c.al):0;
          return <li key={c.id} className="py-2 text-sm"><strong>{c.nome}</strong>
            {!!diff && <span className={diff>0?"ml-2 text-amber-800":"ml-2 text-emerald-700"}>{diff>0?"+":""}{diff} gg</span>}
            {(c.prima||c.fine) && <div className="text-xs text-muted-foreground">{data(c.prima)} – {data(c.fine)}</div>}
            <div>{data(c.dal)} – {data(c.al)}</div>
            {c.sotto?.map(s=><div key={s.id} className="mt-1 border-l-2 pl-2 text-xs">{s.nome} · {data(s.dal)} – {data(s.al)}</div>)}
          </li>;
        })}</ul>
        <p className="text-sm">Ultima fase con date · {data(ultima)} {oltre>0 && <strong className="text-red-700"> · {oltre} gg oltre la fine prevista</strong>}</p>
      </>}
      {errore && <p role="alert">{errore}</p>}
      <div className="flex justify-end gap-2">
        <Button variant="outline" disabled={invio} onClick={chiudi}>Annulla</Button>
        <Button disabled={invio||!cambi.length||!!errore} onClick={async()=>{
          setInvio(true);
          try { await salva(cambi); chiudi(); }
          catch {setErrore("Salvataggio non confermato. Aggiorna il piano e riprova.");setInvio(false);}
        }}>{invio?"Salvataggio…":"Conferma date"}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
