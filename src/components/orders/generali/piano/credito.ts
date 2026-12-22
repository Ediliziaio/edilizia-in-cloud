import { aggiungiMesi } from "@/lib/orders/generali/utileMensile";

export type Flusso = { mese:string; entrate:number; uscite:number };
export type Tranche = { dal:string; al:string; importo:string; tasso:string };
const cifra = (s:string) => /^\d+(?:[.,]\d{1,2})?$/.test(s) ? Number(s.replace(",",".")) : NaN;
const cents = (n:number) => Math.round(n*100);
export function proiettaCredito(flussi:Flusso[], capitale:number, ivaIn:string, ivaOut:string, prestiti:Tranche[]) {
  const a=cifra(ivaIn), b=cifra(ivaOut);
  const inizio=flussi[0]?.mese;
  const fine=flussi.at(-1)?.mese;
  if (!inizio || !fine || !(a<=100 && b<=100) || !Number.isFinite(capitale)) return null;
  const rate=prestiti.map(p=>({...p, somma:cents(cifra(p.importo)), tan:cifra(p.tasso)}));
  if(rate.some(p=>!(p.somma>0 && Number.isSafeInteger(p.somma) && p.tan<=100 && p.dal>=inizio && p.dal<=fine && p.al>=p.dal && p.al<=aggiungiMesi(fine,360)))) return null;
  const ultimo=rate.reduce((m,p)=>p.al>m?p.al:m,fine);
  const dati=new Map(flussi.map(f=>[f.mese,f]));
  let saldo=cents(capitale), picco=0, interessi=0, primo="", quando="", credito=0, dovuta=0;
  const righe=[];
  for(let mese=inizio;mese<=aggiungiMesi(ultimo,1);mese=aggiungiMesi(mese,1)){
    const f=dati.get(mese);
    const inc=cents(f?.entrate??0), pag=cents(f?.uscite??0);
    const iva=Math.round(inc*a/100)-Math.round(pag*b/100);
    const versata=dovuta;
    credito-=iva;
    dovuta=Math.max(0,-credito);
    credito=Math.max(0,credito);
    let erogato=0, rimborso=0, oneri=0;
    for(const p of rate){
      if(p.dal===mese) erogato+=p.somma;
      if(p.al===mese) rimborso+=p.somma;
      if(p.dal<=mese && mese<=p.al) oneri+=Math.round(p.somma*p.tan/1200);
    }
    interessi+=oneri;
    saldo+=inc-pag+iva-versata+erogato-rimborso-oneri;
    if(saldo<0 && !primo) primo=mese;
    if(-saldo>picco){picco=-saldo;quando=mese}
    righe.push({mese,netto:inc-pag,iva,versata,erogato,rimborso,oneri,saldo});
  }
  return {righe,primo,quando,picco,interessi,credito};
}
