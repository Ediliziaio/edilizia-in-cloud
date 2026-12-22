import { aggiungiGiorni, giorniTra } from "./cronoprogramma";

type Calendario = (data:string)=>boolean;
export function fineDaDurata(dal:string, durata:number, lav:Calendario) {
  if(!dal || !Number.isInteger(durata) || durata<1 || durata>3651) return "";
  for(let i=0;i<=3650;i++){
    const d=aggiungiGiorni(dal,i);
    if(lav(d) && --durata===0) return d;
  }
  return "";
}

export function durataDaDate(dal:string, al:string, lav:Calendario) {
  if(!dal || !al || al<dal || giorniTra(dal,al)>3650) return "";
  let n=0;
  for(let d=dal;d<=al;d=aggiungiGiorni(d,1)) if(lav(d)) n++;
  return String(n);
}
