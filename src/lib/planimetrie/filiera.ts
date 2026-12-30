import { leggiPrezzoEuro, totaleRighe, type RigaProposta } from "./preventivoDaPianta";
import type { RigaFabbisogno } from "../../../shared/planimetrie/fabbisogno";

export type Costi = Record<string,string>;
export function costoUnitario(costi:Costi,chiave:string) {
  return leggiPrezzoEuro(costi[chiave] ?? "");
}

// Il margine è sul ricavo, non sul costo. Arrotonda in eccesso al centesimo.
export function scenario(righe:RigaProposta[], costi:Costi, margine:number) {
  if (!Number.isInteger(margine) || margine<0 || margine>=100) return null;
  const nuove:RigaProposta[]=[];
  for(const r of righe){
    if(!r.inclusa){nuove.push(r);continue;}
    const costo=costoUnitario(costi,r.chiave);
    if(costo===null || r.quantita<=0) return null;
    const prezzo=costo===0 ? r.prezzo : Math.ceil(Math.round(costo*100)*100/(100-margine))/100;
    if(!(prezzo>0 && prezzo<=999999999.99)) return null;
    nuove.push({...r,prezzo,fonte:costo===0?r.fonte:undefined});
  }
  return {righe:nuove, totale:totaleRighe(nuove)};
}

export type Fornitura = Pick<RigaFabbisogno,"id"|"materiale"|"quantita"|"unita"|"confezioni">;
const unita={mq:"m²",ml:"m",mc:"m³",pz:"cad",kg:"kg",l:"l"} as const;
export function fornitureOfferta(righe:RigaProposta[]){
  const locali=new Set<string>();
  const materiali:Fornitura[]=[];
  for(const r of righe){
    if(!r.inclusa || r.genere!=="fornitura" || r.unita==="a corpo" || !(r.quantita>0) || !r.gruppoId)continue;
    let gruppo:unknown;
    try{gruppo=JSON.parse(r.gruppoId);}catch{continue;}
    if(!Array.isArray(gruppo)||gruppo[1]!=="locale"||typeof gruppo[2]!=="string"||!gruppo[2])continue;
    locali.add(gruppo[2]);
    materiali.push({id:r.chiave,materiale:r.nome,quantita:r.quantita,unita:unita[r.unita],confezioni:null});
  }
  return {materiali,locali:[...locali]};
}

// Disponibile e ordinato sono quantità distinte, espresse nella stessa unità.
export function residuo(lordo:string, disponibile:string, ordinato:string) {
  const parti=[lordo,disponibile.trim()||"0",ordinato.trim()||"0"].map(s=>s.trim());
  if(parti.some(s=>!/^\d{1,11}([.,]\d{1,3})?$/.test(s)))return null;
  const [q,d,o]=parti.map(s=>Math.round(Number(s.replace(",","."))*1000));
  return Math.max(0,q-d-o)/1000;
}
