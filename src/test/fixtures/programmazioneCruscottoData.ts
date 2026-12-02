import type { CruscottoProgrammazioneDati } from '@/lib/programmazione/cruscotto';
export const cruscottoCompany='a0000000-0000-4000-a000-000000000001';
export const cruscottoPersona='a0000000-0000-4000-a000-000000000006';
export const cruscottoOrder='a0000000-0000-4000-a000-000000000008';
export function cruscottoData():CruscottoProgrammazioneDati{return {
  dal:'2026-11-30',al:'2026-12-06',hr_visibile:true,costi_visibili:true,
  indicatori:{cantieri_aperti:2,cantieri_programmati:1,persone_programmate:1,ore_previste:8,ore_hr:8,ore_rapportini:8,ore_effettive:8,ore_approvate:8,capacita_ore:40,utilizzo_percentuale:20,anomalie:1,giorni_non_rilevati:0},
  persone:[{id:cruscottoPersona,nome:'Mario Rossi',ore_previste:8,ore_hr:8,ore_rapportini:8,ore_effettive:8,capacita_ore:40,disponibilita_ore:32,giorni_non_rilevati:0,interventi_senza_orario:0,cantieri:[cruscottoOrder],numero_cantieri:1,totale_incarichi_cantieri:null,giorni:null,incarichi:null}],
  cantieri:[{id:cruscottoOrder,codice:'C-01',titolo:'Milano',ore_previste:8,ore_rapportini:8,ore_approvate:8,costo_approvato:200,ultimo_rapportino:'2026-11-30',ultima_attivita:'2026-11-30T16:00:00Z'}],
  anomalie:[{id:'materiale:1',tipo:'materiali',gravita:'attenzione',order_id:cruscottoOrder,persona_id:null,giorno:'2026-11-30',titolo:'Materiale richiesto',evidenza:'Richiesta da verificare, non conferma un blocco del cantiere.',azione_url:'/azienda/magazzino'}],
  totali:{persone:1,cantieri:1,anomalie:1},offset:0,limite:50,
};}
