import { useState } from "react";
import type { Pannelli } from "./PannelliGiornata";

export function usePannelli(chiave:string|null, mobile:boolean) {
  function leggi() {
    if (chiave) {
      try {
        const v=JSON.parse(localStorage.getItem(chiave)??"null");
        if(typeof v?.date==="boolean" && typeof v?.risorse==="boolean") return {date:v.date as boolean,risorse:v.risorse as boolean};
      } catch { /* Memoria non disponibile */ }
    }
    // Dal telefono il giorno si cambia dalla riga sopra: la striscia delle date si apre col suo pulsante.
    return {date:!mobile,risorse:!mobile};
  }
  const [stato,set]=useState(()=>({chiave,mobile,v:leggi()}));
  if(stato.chiave!==chiave || stato.mobile!==mobile) set({chiave,mobile,v:leggi()});
  function cambia(next:Pannelli|((old:Pannelli)=>Pannelli)){
    const v=typeof next==="function"?next(stato.v):next;
    set({chiave,mobile,v});
    if(chiave) try {localStorage.setItem(chiave,JSON.stringify(v));} catch { /* Solo in memoria */ }
  }
  return [stato.v,cambia] as const;
}
