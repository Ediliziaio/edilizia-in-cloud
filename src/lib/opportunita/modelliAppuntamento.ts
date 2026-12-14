import { calcolaSlotLiberi, impegniEsterniInFascia, type Fascia, type ParametriSlot } from "./slotCalendario";
import { sovrapposizioni } from "./appuntamentoPrecompilato";

export const modelliAppuntamento = [
  { nome:"Showroom", tipo:"cliente", durata:45, promemoria:60, sede:true, settori:["Divani","Serramenti","Cucine"] },
  { nome:"Sopralluogo", tipo:"sopralluogo_preventivo", durata:60, promemoria:1440, sede:false, settori:["Coperture","Ristrutturazioni","Fotovoltaico","Impianti"] },
  { nome:"Rilievo misure", tipo:"misurazione", durata:90, promemoria:1440, sede:false, settori:["Divani","Serramenti","Cucine","Ristrutturazioni"] },
  { nome:"Verifica tecnica", tipo:"rilievo_tecnico", durata:60, promemoria:60, sede:false, settori:["Fotovoltaico","Impianti","Coperture"] },
  { nome:"Presentazione offerta", tipo:"riunione", durata:30, promemoria:30, sede:null, settori:[] as string[] },
  { nome:"Conferma ordine", tipo:"conferma_ordine", durata:30, promemoria:60, sede:null, settori:[] as string[] },
];
export function showroomDisponibili<T extends {id:string;tipo:string;attiva:boolean|null}>(sedi:T[], sedeCalendario?:string|null){
  return sedi.filter(s => s.attiva && (s.tipo === "showroom" || s.tipo === "negozio") &&
    (!sedeCalendario || s.id === sedeCalendario));
}

export function perSettore(settore="", conShowroom=false){
  const preferito=(m:typeof modelliAppuntamento[number])=>Number(m.settori.includes(settore));
  return modelliAppuntamento.filter(m => !m.sede || conShowroom).sort((a,b)=>preferito(b)-preferito(a));
}

// Stessa verifica per orari a mano e suggeriti. Gli impegni del cliente
// non vanno conteggiati nel massimale giornaliero del calendario.
export function controllaOrario(p:ParametriSlot, impegni:Fascia[], inizio:string, fine:string){
  const ora=(v:string)=>Number(v.slice(0,2))*60+Number(v.slice(3,5));
  if(!inizio || !fine || ora(fine)<=ora(inizio))return "L’ora di fine deve essere successiva all’inizio nello stesso giorno.";
  const data=new Date(p.giorno);
  data.setHours(Number(inizio.slice(0,2)),Number(inizio.slice(3)),0,0);
  if(data.getTime() < (p.adesso??Date.now()) + (p.preavvisoMin??0)*60000)return "Orario passato o preavviso insufficiente.";
  if(sovrapposizioni(inizio,fine,impegni).length)return "Il cliente o l’incaricato ha già un appuntamento in questa fascia.";
  if(impegniEsterniInFascia(p.giorno,inizio,fine,p.occupatiEsterni).length)return "Il calendario esterno è occupato in questa fascia.";
  const risultato=calcolaSlotLiberi({...p,durataMin:ora(fine)-ora(inizio),regole:[{day_of_week:p.giorno.getDay(),start_time:inizio,end_time:fine}]});
  if(risultato.motivoVuoto==="tetto")return "Raggiunto il limite giornaliero del calendario.";
  if(!risultato.slot.includes(inizio))return "Orario già occupato o troppo vicino a un altro appuntamento.";
  return null;
}
