import type {Intervento} from "./giornata";

export function impegniPerRisorsa(lista: Intervento[], tipo:"persone"|"mezzi"){
  const m=new Map<string,Intervento[]>();
  for(const i of lista) for(const id of i[tipo]){
    if(!m.has(id))m.set(id,[]);
    m.get(id)!.push(i);
  }
  return m;
}
export function liberaTra(impegni:Intervento[]|undefined,inizio:string,fine:string){
  return !!inizio && !!fine && inizio<fine && (!impegni || impegni.every(i=>i.inizio && i.fine && i.fine>i.inizio && (i.fine<=inizio||i.inizio>=fine)));
}
export function etichettaTurno(lista:Intervento[]|undefined){
  if(!lista?.length)return "";
  if(lista.some(i=>!i.inizio||!i.fine||i.fine<=i.inizio))return "Orario da verificare";
  const fine=lista.map(i=>i.fine!).sort().at(-1)!;
  const inizio=lista.map(i=>i.inizio!).sort()[0];
  return fine<="14:00"?"Libero dalle "+fine:inizio>="12:00"?"Libero fino alle "+inizio:lista.length===1?inizio+"–"+fine:"Ultimo impegno fino alle "+fine;
}
