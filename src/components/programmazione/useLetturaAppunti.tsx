import {useEffect, useMemo, useState, type ReactNode} from "react";
import {leggiAppunti, type Evidenza} from "@/lib/programmazione/letturaAppunti";
import type {Props} from "./BloccoNote";

export function useLetturaAppunti(testo: string,p:Props) {
  const [letto, aggiorna] = useState("");
  useEffect(()=>{
    const timer=setTimeout(()=>aggiorna(testo),350);
    return ()=>clearTimeout(timer);
  },[testo]);
  const {giornata,persone,commesse,mezzi,squadre,fasi,oggi,alias}=p;
  const esito=useMemo(()=>{
    if (!letto.trim()) return null;
    try {
      return leggiAppunti(letto,{persone,commesse,mezzi,squadre,fasi},giornata,alias,oggi);
    } catch {
      return {righe:[],evidenze:[],conflitti:[],avvisi:["Anteprima non disponibile. Prova con meno righe e controlla con Analizza programmazione."]};
    }
  },[letto,giornata,persone,commesse,mezzi,squadre,fasi,oggi,alias]);
  return {esito:testo.trim() ? esito : null, inAttesa:letto!==testo};
}

const colori={persona:"bg-sky-100",mezzo:"bg-orange-100",cantiere:"bg-emerald-100",ora:"bg-amber-100"};
export function evidenzia(testo:string, evidenze:Evidenza[]) {
  const parti:ReactNode[]=[];
  let pos=0;
  for(const {da,a,tipo} of evidenze) {
    if(da<pos) continue;
    parti.push(testo.slice(pos,da),<span className={colori[tipo]+" rounded-sm"} key={da}>{testo.slice(da,a)}</span>);
    pos=a;
  }
  parti.push(testo.slice(pos)+"\n");
  return parti;
}
