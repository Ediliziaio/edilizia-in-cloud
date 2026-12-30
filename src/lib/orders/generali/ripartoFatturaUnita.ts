import { dividiAlCentesimo } from "./ripartoOperazione";
import { parseDecimalITStrict } from "@/lib/parseDecimalIT";

export type Destinazione = {id:string;nome:string;mq:number|null;valore:number|null};
export type Metodo = "uguali" | "mq" | "valore" | "manuale";
export function ripartoFatturaUnita(netto:number, unita:Destinazione[], metodo:Metodo, importi:Record<string,string>) {
  const totale=Math.round(netto*100);
  if (!Number.isSafeInteger(totale) || totale<=0 || unita.length<2 || new Set(unita.map(x=>x.id)).size!==unita.length)
    return {errore:"Scegli almeno due unità distinte.",quote:[]};
  const pesi=unita.map(u=>metodo==="uguali"?1:metodo==="manuale"?parseDecimalITStrict(importi[u.id]):u[metodo]);
  if (pesi.some(x=>x==null || !Number.isFinite(x) || x<=0))
    return {errore:"Completa i valori delle unità selezionate o cambia criterio.",quote:[]};
  const valori=pesi.map(Number);
  const cifre=metodo==="manuale"?valori:dividiAlCentesimo(netto,valori);
  if (cifre.some(x=>Math.round(x*100)/100!==x || x<=0)) return {errore:"Ogni quota deve valere almeno un centesimo e avere al massimo due decimali.",quote:[]};
  const quote=unita.map((u,k)=>({order_id:u.id,importo:cifre[k]}));
  const resto=totale-cifre.reduce((t,v)=>t+Math.round(v*100),0);
  return {quote,errore:resto ? (resto>0?"Da assegnare ":"Eccedenza ")+(Math.abs(resto)/100).toLocaleString("it-IT",{style:"currency",currency:"EUR"}):null};
}
