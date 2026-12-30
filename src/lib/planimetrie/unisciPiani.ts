import { validaPlanimetria, type Planimetria, type StatoPianta } from "../../../shared/planimetrie/modello";

// Confronta documenti JSON anche dopo il riordino delle proprietà operato da jsonb.
const firma=(valore:unknown)=>JSON.stringify(valore,(_,v)=>v && typeof v==="object"&&!Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
// Quote e testi hanno identità proprie. Proteggere i nodi e le aperture condivisi
// fra due revisioni geometriche concorrenti.
function unisciOggetti<T extends StatoPianta>(base:T, locale:T, remota:T, errore:Error):T {
  const geometria=(s:T)=>firma({...s,muri:[],quote:[],testi:[],elementi:[],aperture:[]});
  if(geometria(base)!==geometria(locale)||geometria(base)!==geometria(remota))throw errore;
  function oggetti<U extends {id:string}>(b:U[],l:U[],r:U[],campi=false){
    const [prima,miei,altri]=[b,l,r].map(v=>new Map(v.map(x=>[x.id,x])));
    if(prima.size!==b.length||miei.size!==l.length||altri.size!==r.length)throw errore;
    return [...new Set([...altri.keys(),...miei.keys()])].flatMap(id=>{
      const x=miei.get(id),y=altri.get(id),z=prima.get(id);
      if(firma(x)===firma(y)||firma(x)===firma(z))return y?[y]:[];
      if(firma(y)===firma(z))return x?[x]:[];
      if(campi&&x&&y&&z){
        const unito={...y};
        for(const k of Object.keys({...z,...x,...y}) as (keyof U)[]){
          if(firma(x[k])===firma(z[k]))continue;
          if(firma(y[k])!==firma(z[k])&&firma(y[k])!==firma(x[k]))throw errore;
          if(Object.hasOwn(x,k))unito[k]=x[k];else delete unito[k];
        }
        return [unito];
      }
      throw errore;
    });
  }
  // Due aperture sulla stessa parete o due estremi della stessa rete richiedono un controllo umano.
  const toccati=(s:T)=>{
    const cambiati=<U extends {id:string}>(a:U[],b:U[])=>{
      const prima=new Map(a.map(v=>[v.id,firma(v)])),dopo=new Map(b.map(v=>[v.id,firma(v)]));
      return [...a,...b].filter(v=>prima.get(v.id)!==dopo.get(v.id));
    };
    const pareti=cambiati(base.aperture,s.aperture).map(v=>"m:"+v.muroId);
    for(const m of cambiati(base.muri,s.muri)){
      pareti.push("m:"+m.id);
      // Anche una parete che si sposta verso un nodo condiviso occupa quel nodo.
      for(const punto of [m.p1,m.p2])pareti.push("n:"+firma(punto));
    }
    const elementi=new Set(cambiati(base.elementi,s.elementi).map(e=>e.id));
    const reti=(s.tracciatiImpianti??[]).flatMap((t,i)=>elementi.has(t.daId)||elementi.has(t.aId)?["r:"+i]:[]);
    return new Set([...pareti,...reti]);
  };
  const miei=toccati(locale);
  if([...toccati(remota)].some(k=>miei.has(k)))throw errore;
  const muri=oggetti(base.muri,locale.muri,remota.muri);
  const aperture=oggetti(base.aperture,locale.aperture,remota.aperture);
  if(aperture.some(a=>!muri.some(m=>m.id===a.muroId)))throw errore;
  return {...remota,muri,aperture,elementi:oggetti(base.elementi,locale.elementi,remota.elementi),
    quote:oggetti(base.quote,locale.quote,remota.quote),testi:oggetti(base.testi,locale.testi,remota.testi,true)};
}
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
    if(comune(p)!==comune(l)||comune(p)!==comune(r)){
      const resto=(v:typeof p)=>firma({...v,fatto:null});
      if(resto(p)!==resto(l)||resto(p)!==resto(r))throw errore;
      return {...r,fatto:unisciOggetti(p.fatto,l.fatto,r.fatto,errore)};
    }
    const proposte=p.proposte.map((pr,j)=>{
      const x=l.proposte[j],y=r.proposte[j];
      if(firma(x)===firma(pr)||firma(x)===firma(y))return y;
      if(firma(y)===firma(pr))return x;
      return unisciOggetti(pr,x,y,errore);
    });
    return {...r,proposte};
  });
  const esito=validaPlanimetria({...remota,livelli});
  if(esito.ok===false)throw new Error("Verifica unione non riuscita. Conserva una copia locale.");
  return esito.planimetria;
}
