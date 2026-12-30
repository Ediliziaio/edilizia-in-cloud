type Misura={valore:number;unita:string;descrizione:string;origine:string};
function misure(dati:unknown){
  if(!dati || typeof dati!=="object"||Array.isArray(dati))throw new Error("Quantità della revisione non disponibili.");
  const m=new Map<string,Misura>();
  for(const [k,v] of Object.entries(dati)){
    if(!v||typeof v!=="object"||!Number.isFinite(v.valore)||typeof v.unita!=="string"||!v.unita)continue;
    m.set(k,{valore:v.valore,unita:v.unita,descrizione:typeof v.descrizione==="string"?v.descrizione:k,origine:typeof v.origine==="string"?v.origine:"non indicata"});
  }
  if(!m.size)throw new Error("Nessuna quantità verificabile nella revisione.");
  return m;
}
export function confrontoMisure(prima:unknown,dopo:unknown){
  const a=misure(prima),b=misure(dopo);
  return [...new Set([...a.keys(),...b.keys()])].sort().map(chiave=>{
    const da=a.get(chiave),aOggi=b.get(chiave);
    const delta=da&&aOggi&&da.unita===aOggi.unita?Math.round((aOggi.valore-da.valore)*10000)/10000:null;
    const stato=!da?"Aggiunta":!aOggi?"Rimossa":delta===null?"Unità cambiata":delta!==0?"Variata":
      da.origine!==aOggi.origine?"Origine cambiata":da.descrizione!==aOggi.descrizione?"Rinominata":"Invariata";
    return {chiave,da,aOggi,delta,stato};
  });
}
