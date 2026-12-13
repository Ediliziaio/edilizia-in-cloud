/** Sconti ODA al centesimo. Le quote persistite dal server restano autorevoli. */
export type ScontoOda = { tipo: 'none' | 'percent' | 'amount'; valore: number };
export interface RigaEconomiaOda { quantity: number;unit_price: number;discount_percent?: number;discount_fixed?: number;global_discount_amount?: number;discount_excluded?: boolean;vat_rate: number;price_pending?: boolean;line_total?: number;vat_amount?: number }
type Decimale = {n:bigint;d:bigint};
function decimale(v: number): Decimale {
 if(!Number.isFinite(Number(v)))throw new Error('Importo non valido');
 const [mantissa,esponente='0']=String(v).toLowerCase().split('e');
 const negativo=mantissa.startsWith('-'),pulito=mantissa.replace(/^[+-]/,'');
 const [intero,frazione='']=pulito.split('.');
 const scala=frazione.length-Number(esponente);
 const n=BigInt((intero||'0')+frazione)*(negativo?-1n:1n);
 return scala>=0?{n,d:10n**BigInt(scala)}:{n:n*10n**BigInt(-scala),d:1n};
}
function rapporto(n:bigint,d:bigint):number {
 const segno=n<0n?-1n:1n,a=n*segno;
 const valore=segno*((a*2n+d)/(d*2n));
 if(valore>BigInt(Number.MAX_SAFE_INTEGER)||valore<BigInt(Number.MIN_SAFE_INTEGER))throw new Error('Importo fuori intervallo');
 return Number(valore);
}
const cent = (n: number) => {const v=decimale(n);return rapporto(v.n*100n,v.d);};
function lordoRiga(q:number,p:number,pct:number):Decimale {
 const a=decimale(q),b=decimale(p),s=decimale(pct);
 return {n:a.n*b.n*(100n*s.d-s.n),d:a.d*b.d*100n*s.d};
}
export function percentualeConsecutiva(testo: string): number | null {
 const parti = testo.split('+').map(v=>v.trim().replace(',','.'));
 if(!parti.length || parti.some(v=>!/^\d+(?:\.\d+)?$/.test(v) || Number(v)>100))return null;
 return Math.round((1-parti.reduce((f,v)=>f*(1-Number(v)/100),1))*100_000_000)/1_000_000;
}
export function economiaOda(righe: RigaEconomiaOda[],sconto?: ScontoOda) {
 const valori=righe.map(r=>{
  const pieno=lordoRiga(r.quantity,r.unit_price,0);
  const lordo=rapporto(pieno.n*100n,pieno.d);
  const grezzo=lordoRiga(r.quantity,r.unit_price,r.discount_percent ?? 0);
  const base=rapporto(grezzo.n*100n,grezzo.d)-cent(r.discount_fixed ?? 0);
  if(base<0)throw new Error('Lo sconto della riga supera il suo importo');
  return {r,lordo,base,grezzo,ammesso:!r.discount_excluded&&!r.price_pending?base:0};
 });
 const ammesso=valori.reduce((s,v)=>s+v.ammesso,0);
 const valore=sconto?.valore ?? 0;
 if(!Number.isFinite(valore)||valore<0||(sconto?.tipo==='percent'&&valore>100))throw new Error('Sconto non valido');
 const globale=sconto?.tipo==='amount'?cent(valore):sconto?.tipo==='percent'?rapporto(BigInt(ammesso)*decimale(valore).n,100n*decimale(valore).d):0;
 if(globale>ammesso)throw new Error('Lo sconto supera il valore delle righe ammesse');
 let cumulativo=0,assegnato=0;
 const righeCalcolate=valori.map(v=>{
  cumulativo+=v.ammesso;
  const progresso=ammesso?rapporto(BigInt(globale)*BigInt(cumulativo),BigInt(ammesso)):0;
  const quota=sconto?progresso-assegnato:cent(v.r.global_discount_amount ?? 0);assegnato=progresso;
  const netto=v.base-quota;
  // Senza nuovi sconti resta esattamente il calcolo storico, anche per basi frazionarie.
  const aliquota=decimale(v.r.vat_rate);
  const iva=cent(v.r.discount_fixed ?? 0)===0&&quota===0
   ? rapporto(v.grezzo.n*aliquota.n,v.grezzo.d*aliquota.d)
   : rapporto(BigInt(netto)*aliquota.n,100n*aliquota.d);
  return { ...v.r,global_discount_amount:quota/100,line_total:netto/100,vat_amount:iva/100 };
 });
 const note=valori.filter(v=>!v.r.price_pending);
 const imponibile=cent(righeCalcolate.reduce((s,r)=>s+(r.price_pending?0:r.line_total),0));
 const iva=cent(righeCalcolate.reduce((s,r)=>s+(r.price_pending?0:r.vat_amount),0));
 const lordo=note.reduce((s,v)=>s+v.lordo,0),dopoRiga=note.reduce((s,v)=>s+v.base,0);
 const scontoFinale=cent(righeCalcolate.reduce((s,r)=>s+(r.price_pending?0:r.global_discount_amount),0));
 return {righe:righeCalcolate,lordo:lordo/100,scontiRiga:(lordo-dopoRiga)/100,subtotale:dopoRiga/100,scontoFinale:scontoFinale/100,
  imponibile:imponibile/100,iva:iva/100,totale:(imponibile+iva)/100,risparmio:(lordo-imponibile)/100,daConfermare:righe.filter(r=>r.price_pending).length};
}
