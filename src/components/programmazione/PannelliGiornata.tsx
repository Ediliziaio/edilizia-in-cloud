import {useRef,useState} from "react";
import { Columns3, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Square } from "lucide-react";

export type Pannelli = { date: boolean; risorse: boolean };

export function PannelliGiornata({visibili, cambia, id}:{
  visibili:Pannelli;
  cambia:(stato:Pannelli)=>void;
  id:string;
}) {
  const {date,risorse} = visibili;
  const Sinistra = date ? PanelLeftClose : PanelLeftOpen;
  const Destra = risorse ? PanelRightClose : PanelRightOpen;
  const soloCentro = !date && !risorse;
  const classe = "inline-flex h-7 items-center justify-center gap-1.5 rounded-md px-2 text-xs font-medium text-slate-500 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-orange-500 aria-expanded:text-[color:var(--blu)] dark:aria-expanded:text-white [&>svg]:h-3.5 [&>svg]:w-3.5 aria-expanded:[&>svg]:text-orange-600";
  const azione = soloCentro ? "Mostra entrambi i pannelli" : "Nascondi entrambi i pannelli";
  return (
    <div role="group" aria-label="Pannelli della giornata"
      className="ml-auto flex items-center gap-0.5 rounded-lg border bg-card p-px">
      <button type="button" className={classe} aria-controls={id+"-date"} aria-expanded={date}
        aria-label={date?"Nascondi date":"Mostra date"} title={date?"Nascondi date":"Mostra date"}
        onClick={()=>cambia({...visibili,date:!date})}>
        <Sinistra size={16} aria-hidden="true"/>Date
      </button>
      <button type="button" className={classe+" max-lg:hidden"} aria-controls={id+"-date "+id+"-risorse"}
        title={azione} aria-label={azione} onClick={()=>cambia({date:soloCentro,risorse:soloCentro})}>
        {soloCentro ? <Columns3 size={16} aria-hidden="true"/> : <Square size={15} aria-hidden="true"/>}
        {soloCentro?"Riapri tutto":"Solo centro"}
      </button>
      <button type="button" className={classe} aria-controls={id+"-risorse"} aria-expanded={risorse}
        aria-label={risorse?"Nascondi persone e mezzi":"Mostra persone e mezzi"} title={risorse?"Nascondi persone e mezzi":"Mostra persone e mezzi"}
        onClick={()=>cambia({...visibili,risorse:!risorse})}>
        Risorse<Destra size={16} aria-hidden="true"/>
      </button>
    </div>
  );
}

export function BordoPannello({sinistro=false}:{sinistro?:boolean}){
  const [dimensione,imposta]=useState(sinistro?152:288);
  const inizio=useRef<{x:number;larghezza:number}|null>(null);
  const min=sinistro?142:230,max=sinistro?240:400;
  const aggiorna=(el:HTMLElement,n:number)=>{
    const px=Math.round(Math.min(max,Math.max(min,n)));
    imposta(px);
    el.parentElement?.parentElement?.style.setProperty(sinistro?"--date":"--risorse",px+"px");
  };
  return <div role="separator" aria-orientation="vertical" aria-label={sinistro?"Larghezza date":"Larghezza risorse"}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={dimensione} tabIndex={0}
    title="Trascina per ridimensionare. Doppio clic per ripristinare."
    className={"absolute inset-y-0 z-10 hidden w-3 cursor-col-resize touch-none items-center justify-center rounded-full hover:bg-orange-100 focus-visible:ring-2 lg:flex "+(sinistro?"-right-3":"-left-3")}
    onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);inizio.current={x:e.clientX,larghezza:e.currentTarget.parentElement!.offsetWidth}}}
    onLostPointerCapture={()=>{inizio.current=null}}
    onPointerMove={e=>{const i=inizio.current;if(i)aggiorna(e.currentTarget,i.larghezza+(sinistro?1:-1)*(e.clientX-i.x))}}
    onDoubleClick={e=>aggiorna(e.currentTarget,sinistro?152:288)}
    onKeyDown={e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight"){e.stopPropagation();e.preventDefault();aggiorna(e.currentTarget,dimensione+(e.key==="ArrowLeft"?-12:12))}}}
    ><span className="h-10 w-1 rounded-full bg-slate-300"/></div>
}
