import { partiOraRoma } from "@/lib/oraLocaleCalendario";
import { TICKET_STATI_CHIUSI, type TicketListItem } from "@/types/tickets";

export function dataOraRoma(iso?:string|null) {
  const {data,hm}=partiOraRoma(iso);
  return data ? data+"T"+hm : "";
}

// Nessuna conversione silenziosa durante il cambio dell'ora.
export function istanteRoma(valore:string) {
  const utc=Date.parse(valore+"Z");
  if(!Number.isFinite(utc)) return null;
  const candidati=[1,2].map(h=>new Date(utc-h*3600000).toISOString())
    .filter(iso=>dataOraRoma(iso)===valore);
  return candidati.length===1 ? candidati[0] : null;
}

export function codeAgenda(righe:TicketListItem[],utente?:string,oggi=partiOraRoma(new Date().toISOString()).data){
  const domani=new Date(Date.parse(oggi+"T00:00Z")+86400000).toISOString().slice(0,10);
  const aperti=righe.filter(r=>!TICKET_STATI_CHIUSI.includes(r.status as never)&&r.status!=="da_fatturare");
  const giorno=(r:TicketListItem)=>partiOraRoma(r.data_intervento_prevista).data;
  return {
    aperti,
    miei:aperti.filter(r=>utente && r.assigned_to===utente),
    oggi:aperti.filter(r=>giorno(r)===oggi),
    domani:aperti.filter(r=>giorno(r)===domani),
    arretrati:aperti.filter(r=>r.data_intervento_prevista && giorno(r)<oggi),
    urgenti:aperti.filter(r=>r.priority==="urgente"),
    liberi:aperti.filter(r=>!r.assigned_to),
    fatture:righe.filter(r=>r.status==="da_fatturare"&&!r.documento_fiscale_id),
  };
}

export function conflittoVisita(righe:TicketListItem[],id:string,tecnico:string,iso:string|null,ore:number|null|undefined){
  if(!tecnico||!iso) return;
  const inizio=Date.parse(iso);
  const durata=(h?:number|null)=>Math.max(1,(h??0)*3600000);
  return righe.find(r=>{
    if(r.id===id||r.assigned_to!==tecnico||!r.data_intervento_prevista||
      TICKET_STATI_CHIUSI.includes(r.status as never)||r.status==="da_fatturare") return false;
    const altro=Date.parse(r.data_intervento_prevista);
    return inizio<altro+durata(r.durata_ore)&&altro<inizio+durata(ore);
  });
}
