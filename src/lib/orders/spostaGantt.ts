import { aggiungiGiorni, giorniTra, type FaseCrono } from "./cronoprogramma";
import type { Vincolo } from "./scenarioCantiere";

export type CambioGantt = { sotto?:ReturnType<typeof import("./spostaSottofasi").spostaSottofasi>; id:string; nome:string; prima:string|null; fine:string|null; dal:string; al:string };
export const pianificabile = (f:FaseCrono) => f.stato==="da_iniziare" && !f.avanzamento &&
  !f.realeInizio && !f.realeFine;
export const modificabile = (f:FaseCrono) => pianificabile(f) && !f.dateIncoerenti && !!f.previstoInizio && !!f.previstoFine;

export function spostaGantt(fasi:FaseCrono[], id:string, delta:number, lav:(d:string)=>boolean, vincoli:Record<string,Vincolo>, date?:{dal:string;al:string}) {
  const indice = new Map(fasi.map(f=>[f.id,f]));
  const origine = indice.get(id);
  if (!origine || !(date ? pianificabile(origine) : modificabile(origine)) || !Number.isInteger(delta) || Math.abs(delta)>3650)
    throw Error("Spostamento non disponibile");
  if(date){
    if(!date.dal || !date.al || date.dal>date.al) throw Error("La fine deve essere uguale o successiva all’inizio.");
    if(giorniTra(date.dal,date.al)>3650) throw Error("Durata oltre il limite di dieci anni");
    if(!lav(date.dal)||!lav(date.al)) throw Error("Scegli inizio e fine nei giorni di lavoro del cantiere.");
  }
  const visitati = new Set<string>();
  let prima = id;
  while (prima) {
    if (visitati.has(prima)) throw Error("Correggi le dipendenze circolari nella simulazione.");
    visitati.add(prima);
    prima = vincoli[prima]?.dopo ?? "";
    if (prima && !indice.has(prima)) throw Error("Fase precedente non disponibile");
  }
  const dopo = vincoli[id]?.dopo;
  const precedente = dopo && indice.get(dopo);
  let partenza=date?.dal ?? aggiungiGiorni(origine.previstoInizio!,delta);
  if(delta<0){
    for(let i=0;i<3660 && !lav(partenza);i++) partenza=aggiungiGiorni(partenza,-1);
    if(!lav(partenza)) throw Error("Nessuna data lavorativa disponibile");
  }
  const coda = [{fase:origine, data:partenza}];
  const cambi:CambioGantt[]=[];
  for(const {fase:f,data} of coda) {
    let dal="",al="";
    if(f.id===id && date){
      ({dal,al}=date);
    } else {
      if(!modificabile(f)) throw Error(f.nome+" ha date mancanti o lavori già iniziati.");
      const inizio=f.previstoInizio!, fine=f.previstoFine!;
      if(giorniTra(inizio,fine)>3650) throw Error("Durata oltre il limite di dieci anni");
      let durata=0;
      for(let d=inizio;d<=fine;d=aggiungiGiorni(d,1)) if(lav(d)) durata++;
      if(!durata) throw Error(f.nome+" non contiene giorni di lavoro. Verifica il calendario.");
      for(let i=0;i<3660 && durata;i++){
        const d=aggiungiGiorni(data,i);
        if(!lav(d)) continue;
        if(!dal) dal=d;
        al=d;
        durata--;
      }
      if(durata) throw Error("Verifica i giorni lavorativi disponibili");
    }
    const inizio=f.previstoInizio, fine=f.previstoFine;
    if(f.id===id && precedente){
      const limite=precedente.realeFine??precedente.previstoFine;
      if(!limite || precedente.dateIncoerenti || dal<=limite) throw Error("Deve iniziare dopo "+precedente.nome);
    }
    if(dal===inizio && al===fine) continue;
    cambi.push({id:f.id,nome:f.nome,prima:inizio,fine,dal,al});
    for(const figlia of fasi) {
      if(vincoli[figlia.id]?.dopo!==f.id) continue;
      if(!figlia.previstoInizio && !figlia.previstoFine && pianificabile(figlia)) continue;
      if(figlia.previstoInizio && figlia.previstoInizio>al && (!figlia.realeInizio || figlia.realeInizio>al)) continue;
      coda.push({fase:figlia,data:aggiungiGiorni(al,1)});
    }
  }
  return cambi;
}
