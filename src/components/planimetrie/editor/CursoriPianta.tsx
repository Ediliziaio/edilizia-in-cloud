import {useContext,useEffect,useRef,useState} from "react";
import {supabase} from "@/integrations/supabase/client";

import { SessionePianta } from "./sessionePianta";
type Segnale={sessione:string;x:number;y:number;vista:string};
type Cursore=Segnale & {scade:number};

export function CursoriPianta({scala}:{scala:number}){
  const contesto=useContext(SessionePianta);
  const gruppo=useRef<SVGGElement>(null);
  const [presenti,mostra]=useState<Cursore[]>([]);
  useEffect(()=>{
    const g=gruppo.current,svg=g?.ownerSVGElement;
    if(!contesto||!g||!svg||typeof supabase.channel!=="function")return;
    const [id,vista]=JSON.parse(contesto) as [string,string];
    const sessione=crypto.randomUUID();
    let attivo=true,pronto=false,ultimo=0;
    const canale=supabase.channel("eic-pianta:"+id,{config:{private:true}})
      .on("broadcast",{event:"puntatore"},({payload:p})=>{
        if(!attivo||!p||p.vista!==vista||p.sessione===sessione||typeof p.sessione!=="string"||
          !/^[a-f0-9-]{36}$/.test(p.sessione)||![p.x,p.y].every(n=>Number.isFinite(n)&&Math.abs(n)<1e7))return;
        const nuovo:Cursore={sessione:p.sessione,vista,x:p.x,y:p.y,scade:Date.now()+5000};
        mostra(lista=>[...lista.filter(c=>c.sessione!==nuovo.sessione).slice(-19),nuovo]);
      }).subscribe(stato=>{pronto=stato==="SUBSCRIBED";});
    function muovi(e:PointerEvent){
      if(!pronto||Date.now()-ultimo<120)return;
      const matrice=g?.getScreenCTM();
      if(!matrice)return;
      const {x,y}=new DOMPoint(e.clientX,e.clientY).matrixTransform(matrice.inverse());
      ultimo=Date.now();
      void canale.send({type:"broadcast",event:"puntatore",payload:{sessione,vista,x:Math.round(x),y:Math.round(y)}}).catch(()=>{pronto=false;});
    }
    const timer=window.setInterval(()=>mostra(lista=>lista.some(c=>c.scade<Date.now())?lista.filter(c=>c.scade>Date.now()):lista),1000);
    svg.addEventListener("pointermove",muovi);
    return ()=>{attivo=false;svg.removeEventListener("pointermove",muovi);clearInterval(timer);void supabase.removeChannel(canale);};
  },[contesto]);
  return <g ref={gruppo} pointerEvents="none" aria-hidden="true">
    {presenti.map(c=><g key={c.sessione} transform={`translate(${c.x} ${c.y}) scale(${1/scala})`}>
      <path d="M0 0 L6 18 L9 10 L18 7 Z" fill="#0369a1" stroke="white"/>
      <text x="12" y="23" fontSize="12" fill="#075985" stroke="white" strokeWidth="3" paintOrder="stroke">Editor {c.sessione.slice(0,4)}</text>
    </g>)}
  </g>;
}
