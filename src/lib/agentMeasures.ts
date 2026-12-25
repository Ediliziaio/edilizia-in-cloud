export function movimentoAI(prima:number|null,dopo:number|null) {
  if(prima==null || dopo==null || !Number.isFinite(prima) || !Number.isFinite(dopo)) return null;
  return (Math.round(dopo*1e6)-Math.round(prima*1e6))/1e6;
}

export function importoAI(valore:number|null,segno=false) {
  return valore===null || !Number.isFinite(valore) ? "—" : valore.toLocaleString("it-IT",{
    style:"currency",currency:"EUR",minimumFractionDigits:2,maximumFractionDigits:6,
    signDisplay:segno?"exceptZero":"auto"
  });
}

export function tassoAI(completate:number,totali:number) {
  if(!Number.isFinite(totali) || !Number.isFinite(completate) || totali<=0 || completate<0 || completate>totali) return "—";
  return Math.round(100*completate/totali)+"%";
}

export function riepilogoAI(righe:{saldo_prima:number;saldo_dopo:number}[]) {
  let entrate=0,uscite=0;
  let continuo=righe.length>0;
  for(const [i,r] of righe.entries()) {
    const delta=movimentoAI(r.saldo_prima,r.saldo_dopo);
    if(delta===null) return null;
    if(i>0 && movimentoAI(r.saldo_dopo,righe[i-1].saldo_prima)!==0) continuo=false;
    if(delta>0) entrate+=Math.round(delta*1e6);
    else uscite-=Math.round(delta*1e6);
  }
  return {entrate:entrate/1e6,uscite:uscite/1e6,continuo,inizio:righe.at(-1)?.saldo_prima??null,fine:righe[0]?.saldo_dopo??null};
}

export function documentiNumero(eventi:{linked_record_id:string|null;linked_record_type:string|null}[]) {
  const unici=new Map<string,Set<string>>();
  for (const {linked_record_id:id,linked_record_type:tipo} of eventi) {
    if(!id || !tipo) continue;
    if(!unici.has(tipo)) unici.set(tipo,new Set());
    unici.get(tipo)!.add(id);
  }
  return Array.from(unici,([tipo,ids])=>({tipo,totale:ids.size})).sort((a,b)=>b.totale-a.totale);
}


type SerieAI = {data:string;count:number}[];

// La RPC usa una finestra mobile: il primo e l'ultimo giorno sono parziali.
export function giorniAI(chiamate:SerieAI,chat:SerieAI,giorni:number,aggiornato:Date) {
  const oggi=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Rome"}).format(aggiornato);
  const fine=Date.parse(oggi+"T00:00:00Z");
  const voce=new Map(chiamate.map(r=>[r.data,r.count]));
  const sito=new Map(chat.map(r=>[r.data,r.count]));
  return Array.from({length:giorni+1},(_,i)=>{
    const data=new Date(fine-(giorni-i)*86400000).toISOString().slice(0,10);
    const telefonate=voce.get(data)??0, sessioni=sito.get(data)??0;
    return {data,giorno:data.slice(8)+"/"+data.slice(5,7),telefonate,sessioni,totale:telefonate+sessioni};
  });
}

export function scaricaDatiAI(nome:string,righe:(string|number|null)[][]) {
  const csv=righe.map(r=>r.map(v=>{
    if(v===null) return "";
    if(typeof v==="number") return String(v).replace(".",",");
    return '"'+(/^\s*[=+@-]/.test(v)?"'":"")+v.replaceAll('"','""')+'"';
  }).join(";")).join("\r\n");
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob(["\uFEFF",csv],{type:"text/csv;charset=utf-8"}));
  a.download=nome+".csv";
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}

export function periodoOperazioniAI(now:Date,days:number) {
  const fine=now.toISOString().slice(0,10);
  const inizio=new Date(now);
  inizio.setUTCDate(inizio.getUTCDate()-days+1);
  return {inizio:inizio.toISOString().slice(0,10),fine};
}

export function andamentoOperazioni(
  rows: {day:string;task_kind:string;n_calls:number;total_spent_eur:number}[],
  fine:string, giorni:number, categoria:string|null
) {
  const fineUTC=Date.parse(fine+"T00:00:00Z");
  const serie=Array.from({length:giorni*2},(_,i)=>{
    const data=new Date(fineUTC-(giorni*2-1-i)*86400000).toISOString().slice(0,10);
    return {data,giorno:data.slice(8)+"/"+data.slice(5,7),operazioni:0,spesa:0};
  });
  const date=new Map(serie.map(r=>[r.data,r]));
  for(const r of rows){
    if(categoria!==null && categoria!==r.task_kind) continue;
    const d=date.get(r.day);
    if(!d) continue;
    d.spesa+=Number(r.total_spent_eur);
    d.operazioni+=Number(r.n_calls);
  }
  const somma=(righe:typeof serie)=>righe.reduce((a,r)=>({
    spesa:a.spesa+r.spesa,operazioni:a.operazioni+r.operazioni
  }),{spesa:0,operazioni:0});
  const corrente=serie.slice(giorni);
  return {corrente,totale:somma(corrente),prima:somma(serie.slice(0,giorni)),dal:serie[0].giorno,al:serie[giorni-1].giorno};
}

// MP05-FIX: traduce task_kind interno in label user-friendly italiano (no modello)
export function humanTaskLabel(taskKind: string): string {
  const map: Record<string, string> = {
    bot_operativo_titolare: "Bot titolare",
    bot_operativo_operaio: "Bot operaio",
    assistenza_clienti: "Assistenza clienti",
    lead_qualificazione: "Qualifica lead",
    vision_ddt: "Analisi bolle",
    vision_cantiere: "Foto cantiere",
    parse_rapportino: "Rapportini",
    computo_metrico: "Computo metrico",
    bank_categorize: "Categorizzazione bancaria",
    chat_routine: "Chat generica",
    audio_transcription: "Trascrizione audio",
    email_ai_l3_batch: "Analisi email in gruppo",
    email_opportunita: "Email delle opportunità",
    email_ai_evento: "Eventi da email",
    email_embedding: "Indicizzazione email",
    default: "Chat AI",
  };
  return map[taskKind] ?? (taskKind || "Altro").replaceAll("_"," ");
}


export function euroBreve(n:number) {
  if(n!==0 && Math.abs(n)<0.01) return importoAI(n);
  return n.toLocaleString("it-IT",{style:"currency",currency:"EUR"});
}
