import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello";

// Confronta documenti JSON anche dopo il riordino delle proprietà operato da jsonb.
const firma=(valore:unknown)=>JSON.stringify(valore,(_,v)=>v && typeof v==="object"&&!Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export function unisciPiani(base:Planimetria,locale:Planimetria,remota:Planimetria){
  const struttura=(d:Planimetria)=>firma({...d,livelli:d.livelli.map(p=>p.id)});
  if(struttura(base)!==struttura(locale)||struttura(base)!==struttura(remota)){
    throw new Error("Struttura o dati generali cambiati. Conserva una copia locale prima di ricaricare.");
  }
  const livelli=base.livelli.map((p,i)=>{
    const l=locale.livelli[i],r=remota.livelli[i];
    const b=firma(p),a=firma(l),c=firma(r);
    if(a===b||a===c)return r;
    if(c===b)return l;
    // Unire varianti diverse è sicuro solo se lo stato iniziale e le proprietà del piano coincidono.
    const comune=(v:typeof p)=>firma({...v,proposte:v.proposte.map(pr=>pr.id)});
    const errore=new Error("Modifiche sovrapposte su "+p.nome+". Nessuna versione è stata sovrascritta.");
    if(comune(p)!==comune(l)||comune(p)!==comune(r))throw errore;
    const proposte=p.proposte.map((pr,j)=>{
      const x=l.proposte[j],y=r.proposte[j];
      if(firma(x)===firma(pr)||firma(x)===firma(y))return y;
      if(firma(y)===firma(pr))return x;
      throw errore;
    });
    return {...r,proposte};
  });
  const esito=validaPlanimetria({...remota,livelli});
  if(esito.ok===false)throw new Error("Verifica unione non riuscita. Conserva una copia locale.");
  return esito.planimetria;
}
