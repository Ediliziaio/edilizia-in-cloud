import { aggiungiGiorni } from "./cronoprogramma";
import { durataDaDate, fineDaDurata } from "./durataGantt";
import type { Sottofase } from "./sottofasi";
import type { CambioGantt } from "./spostaGantt";

export function spostaSottofasi(c:CambioGantt, righe:readonly Sottofase[], lav:(d:string)=>boolean) {
  return righe.flatMap(s=>{
    const prima=s.data_inizio, fine=s.data_fine;
    if(!prima && !fine) return [];
    if(!prima || !fine || !c.prima || prima<c.prima || prima>fine)
      throw Error("Completa o correggi le date di "+s.name);
    if(s.fatta || s.iniziata_il || s.percentuale || s.giorni_lavorati || s.quantita_fatta)
      throw Error("Lavorazione già iniziata: "+s.name);
    const offset=prima===c.prima?"0":durataDaDate(c.prima,aggiungiGiorni(prima,-1),lav);
    const durata=Number(durataDaDate(prima,fine,lav));
    if(offset==="" || !durata) throw Error("Verifica il calendario di "+s.name);
    const dal=c.prima===c.dal?prima:fineDaDurata(c.dal,Number(offset)+1,lav);
    const al=c.prima===c.dal?fine:fineDaDurata(dal,durata,lav);
    if(!dal || !al || al>c.al) throw Error("La sottofase "+s.name+" supera la fine della fase. Estendi la durata.");
    return [{id:s.id,nome:s.name,prima,fine,dal,al,giorni:s.giorni??null}];
  });
}
