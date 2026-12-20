import { posaCasa } from "./posaCasa";
import { dimensioniModulo, normalizzaRotazioneModulo, posizioneModuloValida, type DisegnoCommercialeFv, type FaldaFv } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";

export function angoloBordo(f: FaldaFv) {
  let lunghezza = 0, angolo = 0;
  f.punti.forEach((a,i) => {
    const b = f.punti[(i+1)%f.punti.length], x=b.x-a.x, y=b.y-a.y;
    if (Math.hypot(x,y) > lunghezza) {
      lunghezza = Math.hypot(x,y);
      angolo = Math.atan2(y,x)*180/Math.PI;
    }
  });
  return Math.round((((angolo+225)%90)-45)*10)/10;
}

// Ruota i centri e gli assi insieme, mantenendo distanze, identificativi e orientamenti relativi.
export function provaRotazione(piano: DisegnoCommercialeFv, id: string, delta: number, gruppo: boolean | ReadonlySet<string>, dx=0, dy=0) {
  const origine = piano.pannelli.find(p=>p.id===id);
  if (!origine || !Number.isFinite(delta)) return null;
  const scelti = piano.pannelli.filter(p=>typeof gruppo !== "boolean" ? gruppo.has(p.id) && p.faldaId===origine.faldaId : gruppo ? p.faldaId===origine.faldaId : p.id===id);
  if (!scelti.length || scelti.some(p=>p.supporto) || scelti.length>500) return null;
  const cx = scelti.reduce((s,p)=>s+p.x+dimensioniModulo(p,piano.modulo).w/2,0)/scelti.length;
  const cy = scelti.reduce((s,p)=>s+p.y+dimensioniModulo(p,piano.modulo).h/2,0)/scelti.length;
  const a=delta*Math.PI/180, cos=Math.cos(a), sin=Math.sin(a);
  const ids=new Set(scelti.map(p=>p.id));
  const pannelli=piano.pannelli.map(p=>{
    if (!ids.has(p.id)) return p;
    const {w,h}=dimensioniModulo(p,piano.modulo);
    const x=p.x+w/2-cx, y=p.y+h/2-cy;
    return {...p,x:dx+cx+cos*x-sin*y-w/2,y:dy+cy+sin*x+cos*y-h/2,
      rotazione:normalizzaRotazioneModulo((p.rotazione??0)+delta)};
  });
  const proposta={...piano,pannelli};
  const errori=pannelli.filter(p=>ids.has(p.id)&&!posizioneModuloValida(proposta,p));
  return {proposta,errori,numero:scelti.length};
}

// Ingombro orientato sul bordo dominante, senza sostituire i contorni originali.
export function ingombroFalde(falde: FaldaFv[]) {
  const punti = falde.flatMap(f => f.punti);
  if (punti.length < 3) return null;
  let migliore = {larghezza: Infinity, profondita: Infinity};
  for (const f of falde) {
    const a = angoloBordo(f)*Math.PI/180;
    const x = punti.map(p => p.x*Math.cos(a)+p.y*Math.sin(a));
    const y = punti.map(p => p.y*Math.cos(a)-p.x*Math.sin(a));
    const larghezza = Math.max(...x)-Math.min(...x);
    const profondita = Math.max(...y)-Math.min(...y);
    if (larghezza*profondita < migliore.larghezza*migliore.profondita)
      migliore = {larghezza, profondita};
  }
  return {larghezza: +migliore.larghezza.toFixed(2), profondita: +migliore.profondita.toFixed(2)};
}

import { disponiModuliOttimizzati } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
export function posaRapidaMappa(piano:DisegnoCommercialeFv,n:number) {
 const angoli=[...new Set([...piano.falde.map(angoloBordo),0])];
 let migliore=posaCasa(piano,n)??piano; if(migliore.pannelli.length===n)return migliore;
 for(const gradi of angoli){
  const prova=disponiModuliOttimizzati(piano,n,"auto",undefined,gradi);
  if(prova.pannelli.length>migliore.pannelli.length)migliore=prova;
  if(migliore.pannelli.length>=n)break;
 }
 return migliore;
}
