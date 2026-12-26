import { spostaSottofasi } from "@/lib/orders/spostaSottofasi";
import type { Sottofase } from "@/lib/orders/sottofasi";
import { durataDaDate, fineDaDurata } from "@/lib/orders/durataGantt";
import { useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { giorniTra, type FaseCrono } from "@/lib/orders/cronoprogramma";
import { spostaGantt, type CambioGantt } from "@/lib/orders/spostaGantt";
import type { Vincolo } from "@/lib/orders/scenarioCantiere";

const data = (d:string|null) => d ? d.split("-").reverse().join("/") : "—";

type Modo = "sposta"|"allunga";
/** Dove scrivere le date nuove perché il bordo del riquadro non le tagli: sopra la barra vicino al fondo, e spostate di `x`. */
type Mossa = {modo:Modo; giorni:number; passo:number; sopra:boolean; x:number};
const LARGHEZZA_DATE = 250;

function postoDate(presa:HTMLElement,modo:Modo,px:number):Pick<Mossa,"sopra"|"x">{
  const riquadro=presa.closest("[role=region]")?.getBoundingClientRect(), barra=presa.parentElement!.getBoundingClientRect();
  if(!riquadro) return {sopra:false,x:0};
  const nomi=(parseFloat(getComputedStyle(presa).getPropertyValue("--nomi"))||0)*16;
  const inizio=barra.left+(modo==="sposta"?px:0);
  const posto=Math.max(riquadro.left+nomi+4,Math.min(inizio,riquadro.right-LARGHEZZA_DATE));
  return {sopra:riquadro.bottom-barra.bottom<40,x:posto-inizio};
}

/** Un punto della barra da prendere col dito o col mouse: dice di quanti giorni ci si è spostati, Esc annulla. */
function Presa({modo,giorni,suMossa,fatto,...resto}:{
  modo:Modo; giorni:number; suMossa:(m:Mossa|null)=>void; fatto:(delta:number)=>void;
  className:string; title?:string; "aria-label":string; children?:ReactNode;
}){
  const gesto=useRef<{id:number; x:number; passo:number}|null>(null);
  const annulla=()=>{ gesto.current=null; suMossa(null); };
  return <button type="button" {...resto}
    onPointerDown={e=>{
      if(e.button!==0 || gesto.current) return;
      const passo=e.currentTarget.closest("[data-tempo]")!.getBoundingClientRect().width/giorni;
      if(!passo) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      gesto.current={id:e.pointerId,x:e.clientX,passo};
    }}
    onPointerMove={e=>{
      const g=gesto.current;
      if(g?.id!==e.pointerId) return;
      const mossi=Math.round((e.clientX-g.x)/g.passo);
      suMossa({modo,giorni:mossi,passo:g.passo,...postoDate(e.currentTarget,modo,mossi*g.passo)});
    }}
    onPointerCancel={annulla} onLostPointerCapture={annulla}
    onPointerUp={e=>{
      const g=gesto.current;
      if(g?.id!==e.pointerId) return;
      annulla();
      fatto(Math.round((e.clientX-g.x)/g.passo));
    }}
    onClick={e=>{if(!e.detail) fatto(0);}}
    onKeyDown={e=>{
      if(e.key==="Escape" && gesto.current){ e.stopPropagation(); annulla(); }
      else if(e.key==="ArrowLeft"||e.key==="ArrowRight"){ e.preventDefault(); fatto(e.key==="ArrowLeft"?-1:1); }
    }}/>;
}

/**
 * La barra che si trascina (25/12/2026): il corpo sposta, il bordo destro allunga o accorcia. Mentre si trascina si
 * leggono le date nuove, e in ogni caso si salva solo dalla finestra di conferma.
 */
export function TrascinaFase({fase,left,width,giorni,proponi,allunga,anteprima}:{
  fase:FaseCrono; left:number; width:number; giorni:number; proponi:(delta:number)=>void;
  /** Il bordo destro: di quanti giorni cambia la fine. */
  allunga:(delta:number)=>void;
  /** Le date che ne verrebbero, da scrivere accanto alla barra mentre la si trascina. */
  anteprima:(modo:Modo,delta:number)=>{dal:string;al:string}|null;
}){
  const t=useT();
  const [mossa,setMossa]=useState<Mossa|null>(null);
  const suMossa=(m:Mossa|null)=>setMossa(prima=>prima?.giorni===m?.giorni?prima:m);
  const date=mossa?.giorni ? anteprima(mossa.modo,mossa.giorni) : null;
  const px=mossa ? mossa.giorni*mossa.passo : 0;
  return <span className={cn("absolute inset-y-0 min-w-3",mossa?"z-[5]":"z-[2]")} style={{left:left+"%",width:width+"%"}}>
    <Presa modo="sposta" giorni={giorni} suMossa={suMossa} fatto={proponi}
      className="tap-compact absolute inset-x-0 inset-y-1 touch-pan-y cursor-grab rounded outline-none hover:ring-2 hover:ring-primary/50 focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
      aria-label={t("Sposta {nome}",{nome:fase.nome})} title={t("Trascina per spostare, dal bordo destro per allungare. Un clic apre le date.")}/>
    <Presa modo="allunga" giorni={giorni} suMossa={suMossa} fatto={allunga}
      className="tap-compact group absolute inset-y-1 -right-1.5 flex w-3 touch-none cursor-ew-resize items-center justify-center rounded outline-none focus-visible:ring-2 focus-visible:ring-ring"
      aria-label={t("Allunga {nome}",{nome:fase.nome})}>
      <span aria-hidden="true" className="h-3 w-1 rounded-full bg-primary/50 group-hover:h-4 group-hover:bg-primary"/>
    </Presa>
    {!!mossa?.giorni && <span role="status" className="pointer-events-none absolute inset-y-1 left-0 rounded border-2 border-primary bg-primary/20"
      style={mossa.modo==="sposta"?{width:"100%",transform:`translateX(${px}px)`}:{width:`max(4px, calc(100% + ${px}px))`}}>
      <span style={{left:mossa.x}} className={cn("absolute whitespace-nowrap",mossa.sopra?"bottom-full mb-1":"top-full mt-1","rounded bg-primary px-2 py-1 text-xs font-semibold tabular-nums text-primary-foreground shadow")}>
        {date?`${data(date.dal)} → ${data(date.al)} · `:""}{mossa.giorni>0?"+":""}{mossa.giorni} gg
      </span>
    </span>}
  </span>;
}

export function AnteprimaGantt({sottofasi,figlia,id,delta,fine:fineProposta,fasi,lav,vincoli,salva,chiudi,scadenza}:{
  sottofasi?:ReadonlyMap<string,readonly Sottofase[]>; figlia?:boolean;
  /** La fine scelta trascinando il bordo della barra: la finestra si apre già con quella. */
  fine?:string|null;
  id:string; delta:number; fasi:FaseCrono[]; lav:(d:string)=>boolean; vincoli:Record<string,Vincolo>;
  salva:(c:CambioGantt[])=>Promise<unknown>; chiudi:()=>void; scadenza?:string|null;
}){
  const fase=fasi.find(f=>f.id===id)!;
  const [dal,inizio]=useState(fase.previstoInizio??"");
  const [fineManuale,finePrevista]=useState(fineProposta??fase.previstoFine??"");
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
