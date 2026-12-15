import { isAnsweredOutcome } from "./adsCallCenterReport";
import { differenceInCalendarDays, addDays, getDay, parseISO } from "date-fns";

export type Orario = {inizio:string;fine:string;sabato:boolean};
export const minuti = (s:string) => Number(s.slice(0,2))*60+Number(s.slice(3,5));
const roma = new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome",dateStyle:"short",timeStyle:"short",hourCycle:"h23"});
const parti = (s:string) => roma.format(new Date(s)).replace(",","").split(" ");

// Finestra diurna in ora civile italiana. Le domeniche sono sempre escluse.
export function minutiUfficio(da:string,a:string,o:Orario) {
  const start=minuti(o.inizio),end=minuti(o.fine);
  if (!(start<end) || !(Date.parse(a)>=Date.parse(da))) return null;
  const [inizio,primo]=parti(da),[fine,ultimo]=parti(a);
  const d=parseISO(inizio);
  const giorni=differenceInCalendarDays(parseISO(fine),d);
  let totale=0;
  for(let i=0;i<=giorni;i++){
    const g=getDay(addDays(d,i));
    if(g===0 || (g===6 && !o.sabato)) continue;
    totale+=Math.max(0,Math.min(end,i===giorni?minuti(ultimo):end)-Math.max(start,i===0?minuti(primo):start));
  }
  return totale;
}

type Lead={id:string;created_at:string;first_name:string|null;last_name:string|null};
type Evento={id:string;contact_id:string|null;started_at:string|null;outcome?:string|null};
export function tempiContatto(lead:Lead[],eventi:Evento[],orario:Orario){
  const perId=new Map<string,Evento[]>();
  for(const e of new Map(eventi.map(e=>[e.id,e])).values()){
    if(!e.contact_id||!e.started_at) continue;
    const righe=perId.get(e.contact_id)??[];
    righe.push(e);
    perId.set(e.contact_id,righe);
  }
  return lead.map(c=>{
    const log=(perId.get(c.id)??[]).filter(e=>Date.parse(e.started_at!)>=Date.parse(c.created_at)).sort((a,b)=>Date.parse(a.started_at!)-Date.parse(b.started_at!));
    const primo=log[0]?.started_at;
    return {...c,tentativi:log.length,solari:primo?Math.floor((Date.parse(primo)-Date.parse(c.created_at))/60000):null,
      lavoro:primo?minutiUfficio(c.created_at,primo,orario):null, ingresso:roma.format(new Date(c.created_at))};
  });
}

export function fasceRisposte(lead: Pick<Lead,"id"|"created_at">[], eventi: Evento[]) {
  const arrivi = new Map(lead.map(c => [c.id, Date.parse(c.created_at)]));
  const fasce = Array.from({length:7}, () => Array.from({length:4}, () => ({totale:0, risposte:0})));
  for (const e of new Map(eventi.map(e => [e.id,e])).values()) {
    if (!e.contact_id || !e.started_at || !(Date.parse(e.started_at) >= (arrivi.get(e.contact_id) ?? Infinity))) continue;
    const [data, ora] = parti(e.started_at);
    const giorno = (getDay(parseISO(data))+6)%7;
    const cella = fasce[giorno][ora<"09:00"?0:ora<"13:00"?1:ora<"18:00"?2:3];
    cella.totale++;
    if (isAnsweredOutcome(e.outcome)) cella.risposte++;
  }
  return fasce;
}
