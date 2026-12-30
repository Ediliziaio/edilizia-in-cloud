import { capitaleGiorni, interessiSu, fineMese, type Fonte, type Movimento } from "./investitoriConti";
import { aggiungiMesi } from "./pianoCategorie";

type Passo = Pick<Movimento,"data"|"importo"|"tipo">;
export type PagamentoInteressi = "scadenza" | "mensile" | "trimestrale";
export type SceltaOneri = { pagamento:PagamentoInteressi; sostituisci:string[] };

// Ogni scadenza usa il maturato cumulato per compensare gli arrotondamenti.
// Le somme già pagate o programmate conservano le proprie date.
export function oneriDebito(f:Fonte, passi:Passo[], pagamento:PagamentoInteressi) {
  const uscite:{mese:string;tipo:"interessi"|"spese";centesimi:number}[]=[];
  const ordinati=[...passi].sort((a,b)=>a.data.localeCompare(b.data));
  const inizio=ordinati.find(x=>x.tipo==="versamento")?.data;
  let spese=0, interessi=0, saldo=0;
  let errore="";
  for(const x of ordinati){
    const c=Math.round(x.importo*100);
    if(x.tipo==="versamento") saldo+=c;
    if(x.tipo==="rimborso" || x.tipo==="accollo") saldo-=c;
    if(saldo<0) errore="Controlla le date di erogazioni, rimborsi e accolli.";
    if(x.tipo==="interessi" || x.tipo==="spese"){
      uscite.push({mese:x.data.slice(0,7),tipo:x.tipo,centesimi:c});
      if(x.tipo==="interessi") interessi+=c;
      else spese+=c;
    }
  }
  const residue=Math.round((f.speseIniziali??0)*100)-spese;
  const dataSpese=f.dataInizio??inizio;
  if(residue>0){
    if(!dataSpese) errore="Manca la data delle spese iniziali.";
    else uscite.push({mese:dataSpese.slice(0,7),tipo:"spese",centesimi:residue});
  }
  if(!inizio) return {uscite,errore};
  if(f.tassoPct==null || !Number.isFinite(f.tassoPct) || f.tassoPct<0 || !f.scadenza || f.scadenza<inizio)
    return {uscite,errore:"Indica tasso annuo e scadenza. Per un prestito gratuito inserisci 0%."};
  if(ordinati.some(x=>(x.tipo==="rimborso" || x.tipo==="accollo") && x.data>f.scadenza!))
    return {uscite,errore:"Un rimborso o accollo è successivo alla scadenza."};
  const fine=f.scadenza.slice(0,7);
  let mese=pagamento==="scadenza"?fine:inizio.slice(0,7);
  for(let n=0;n<600;n++,mese=aggiungiMesi(mese,1)){
    if(pagamento==="trimestrale" && mese!==fine && Number(mese.slice(5))%3!==0) continue;
    const al=mese===fine?f.scadenza:fineMese(mese);
    const dovuto=Math.round(interessiSu(capitaleGiorni(ordinati,al),f.tassoPct)*100);
    if(dovuto>interessi){
      uscite.push({mese,tipo:"interessi",centesimi:dovuto-interessi});
      interessi=dovuto;
    }
    if(mese===fine) return {uscite,errore};
  }
  return {uscite,errore:"Durata oltre il limite di simulazione."};
}
