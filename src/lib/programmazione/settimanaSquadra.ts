import { interventoDaCommessa, spostaGiorno, type Giornata, type CommessaGiorno } from "./giornata";
import type { AnteprimaGiornate } from "./salvataggi";

export function settimanaDi(data: string) {
  const offset = (new Date(data+"T12:00:00Z").getUTCDay()+6)%7;
  return Array.from({length:7},(_,i)=>spostaGiorno(data,i-offset));
}

export interface PianoTurni {
  date: string[];
  persone: string[];
  turni?:Record<string,string[]>;
  commessa: CommessaGiorno;
  faseId: string|null;
  inizio: string;
  fine: string;
}
export interface BozzaLetta {
  esiste:boolean;
  versione:number;
  stato:string;
  completa?:boolean;
  interventi:Giornata["interventi"];
}
export async function verificaSettimana(
  piano:PianoTurni,
  leggi:(data:string)=>Promise<BozzaLetta>,
  verifica:(giornate:Giornata[])=>Promise<AnteprimaGiornate>,
) {
  const {date,persone,commessa,faseId,inizio,fine}=piano;
  if (!date.length || date.length>7 || new Set(date).size!==date.length || !persone.length ||
    !inizio || !fine || fine<=inizio || commessa.chiusa) throw Error("Controlla giorni, persone e orario.");
  const versioni:Record<string,number>={};
  const giornate=await Promise.all(date.map(async giorno=>{
    const g=await leggi(giorno);
    if(!g || g.stato==="pubblicata" || (g.esiste && (!Array.isArray(g.interventi)||!Number.isInteger(g.versione))))
      throw Error("Giornata pubblicata o non verificabile in Programmazione ("+giorno+").");
    versioni[giorno]=g.esiste?g.versione:0;
    const squadra=[...new Set(piano.turni?.[giorno]??persone)];
    if(!squadra.length || squadra.some(id=>!persone.includes(id))) throw Error("Controlla la squadra del "+giorno);
    const nuovo=interventoDaCommessa(commessa,{faseId,inizio,fine,persone:squadra});
    return {giorno,parziale:!g.esiste||g.completa===false,interventi:[...(g.esiste?g.interventi:[]),nuovo]};
  }));
  const esito=await verifica(giornate);
  if(date.some(d=>versioni[d]!==esito.versioni[d])) throw Error("Un collega ha modificato la settimana. Ripeti il controllo.");
  return {giornate, ...esito};
}
