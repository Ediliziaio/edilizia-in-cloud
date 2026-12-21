import type {Originale,Scelta} from "./estere";

export type Preferenza = { aliquota:string; creata:number; scade:number };
export function chiavePreferenza(archivio:string,f:Originale,s:Scelta){
  if(!f.cedente_piva?.trim()||!f.cedente_paese||f.tipo_documento!=="TD01"||
     f.iva_totale!==0||f.imponibile_totale!==f.totale_documento||
     !["servizi","spediti","italia"].includes(s.operazione??""))return "";
  return archivio+".preferenza."+JSON.stringify([f.cedente_paese,f.cedente_piva.trim().toUpperCase(),s.operazione]);
}

export function suggerimento(k:string):Preferenza|undefined{
  if(!k)return;
  try{
    const p:Preferenza|null=JSON.parse(localStorage.getItem(k)??"null");
    if(p&&Number.isFinite(p.scade)&&p.scade>Date.now()&&["4","5","10","22"].includes(p.aliquota))return p;
    if(p)localStorage.removeItem(k);
  }catch{return}
}

export function promemoria(termini:string[],oggi:string){
  const ordinati=termini.filter(Boolean).sort();
  const passati=ordinati.filter(d=>d<oggi).length;
  return {passati,prossimo:ordinati[passati],totale:ordinati.length};
}
