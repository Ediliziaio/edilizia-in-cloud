import { z } from 'zod';

// z.guid(): gli id sono quelli del database, che accetta anche forme fuori dallo standard RFC. z.uuid() le
// rifiuta, e per una sola persona o commessa così si perdeva tutta la pagina «Ore e verifiche».
const numero = z.number().finite().nullable();
const persona = z.object({
  id:z.guid(),nome:z.string(),ore_previste:numero,ore_hr:numero,ore_rapportini:numero,ore_effettive:numero,
  capacita_ore:numero,disponibilita_ore:numero,giorni_non_rilevati:z.number(),interventi_senza_orario:z.number(),cantieri:z.array(z.guid()).max(200),numero_cantieri:z.number(),totale_incarichi_cantieri:numero,
  incarichi:z.array(z.object({order_id:z.guid(),codice:z.string().nullable(),titolo:z.string(),ruolo:z.string(),ruolo_nome:z.string(),responsabile:z.boolean(),dal:z.string().nullable(),al:z.string().nullable(),origine:z.string()})).nullable(),
  giorni:z.array(z.object({giorno:z.string(),previste:numero,hr:numero,rapportini:numero,effettive:numero,capacita:numero})).nullable(),
});
const cantiere = z.object({id:z.guid(),codice:z.string().nullable(),titolo:z.string(),ore_previste:numero,ore_rapportini:numero,ore_approvate:numero,costo_approvato:numero,ultimo_rapportino:z.string().nullable(),ultima_attivita:z.string().nullable()});
const anomalia = z.object({id:z.string(),tipo:z.string(),gravita:z.string(),order_id:z.guid().nullable(),persona_id:z.guid().nullable(),giorno:z.string().nullable(),titolo:z.string(),evidenza:z.string(),azione_url:z.string().startsWith('/azienda/')});
const schema = z.object({
  dal:z.string(),al:z.string(),hr_visibile:z.boolean(),costi_visibili:z.boolean(),
  indicatori:z.object({cantieri_aperti:z.number(),cantieri_programmati:z.number(),persone_programmate:z.number(),ore_previste:numero,ore_hr:numero,ore_rapportini:numero,ore_effettive:numero,ore_approvate:numero,capacita_ore:numero,utilizzo_percentuale:numero,anomalie:z.number(),giorni_non_rilevati:numero}),
  persone:z.array(persona).max(200),cantieri:z.array(cantiere).max(200),anomalie:z.array(anomalia).max(200),
  totali:z.object({persone:z.number(),cantieri:z.number(),anomalie:z.number()}),offset:z.number(),limite:z.number(),
});
export type CruscottoProgrammazioneDati = z.infer<typeof schema>;
export type VistaCruscotto = 'persone'|'cantieri'|'anomalie';
export interface FiltriCruscotto {persona_id?:string;order_id?:string;anomalia?:string;solo?:'programmati'|'rilevati'|'capacita';offset?:number;limite?:number}

/** Controllo del contratto remoto e seconda barriera per i campi economici. */
export function leggiCruscotto(data:unknown):CruscottoProgrammazioneDati {
  const parsed=schema.parse(data);
  if(!parsed.costi_visibili)parsed.cantieri=parsed.cantieri.map((c):CruscottoProgrammazioneDati['cantieri'][number]=>({...c,costo_approvato:null}));
  if(!parsed.hr_visibile){
    parsed.indicatori.ore_hr=null;parsed.indicatori.capacita_ore=null;parsed.indicatori.utilizzo_percentuale=null;
    parsed.persone=parsed.persone.map((p):CruscottoProgrammazioneDati['persone'][number]=>({...p,ore_hr:null,capacita_ore:null,disponibilita_ore:null,giorni:p.giorni?.map((g):NonNullable<CruscottoProgrammazioneDati['persone'][number]['giorni']>[number]=>({...g,hr:null,capacita:null}))??null}));
  }
  return parsed;
}
export function oreCruscotto(value:number|null|undefined):string {return value==null?'Da definire':`${new Intl.NumberFormat('it-IT',{maximumFractionDigits:2}).format(value)} h`;}

export function differenzaOre(piano:number|null,rilevate:number|null,incompleto=false){
 if(incompleto||piano==null||rilevate==null)return "Dati incompleti";
 const delta=Math.round((rilevate-piano)*100)/100;
 return (delta>0?"+":"")+oreCruscotto(delta);
}

// Proiezione descrittiva sulle sole giornate con ore confrontabili.
// Non aggiorna mai presenze, costi, durata del cantiere o dati di pianificazione.
export function proiezioneOre(giorni:{giorno:string;previste?:number|null;effettive?:number|null}[],oggi:string){
 const validi=giorni.filter(g=>g.giorno<oggi&&g.previste!=null&&g.previste>0&&g.effettive!=null&&g.effettive>=0);
 const future=giorni.reduce((tot,g)=>tot+(g.giorno>oggi&&g.effettive==null&&g.previste!=null&&g.previste>0?g.previste:0),0);
 if(validi.length<3||!future)return null;
 const piano=validi.reduce((n,g)=>n+g.previste!,0);
 const ore=validi.reduce((n,g)=>n+g.effettive!,0);
 return {campione:validi.length,pianificate:future,stima:Math.round(future*ore/piano*100)/100};
}
