// La RPC filtra prima per autorizzazioni, utente, azienda e assistente.
const parole = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
export const chiaveRicordo = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function selezionaRicordi<T extends { id: string; content: string; memory_type?: string; source?: string }>(
  candidati: T[], domanda: string, override=new Map<string,string>(),
): T[] {
  const termini = parole(domanda);
  const visti = new Set<string>();
  return senzaConflitti(candidati.filter(r=>!r.source?.startsWith("demo_")),override).map(r => {
    const paroleComuni = [...parole(r.content)].filter(p => termini.has(p)).length;
    const priorita = (r.memory_type === "avoid" ? 2 : 0) + (r.source === "user_explicit" ? 1 : 0);
    return { r, punti: paroleComuni * 4 + priorita };
  }).sort((a,b) => b.punti - a.punti).filter(({r}) => {
    const key = chiaveRicordo(r.content);
    if (!key || visti.has(key)) return false;
    visti.add(key);
    return true;
  }).slice(0,5).map(({r}) => r);
}

// Segnala possibili revisioni senza modificare o disattivare ricordi.
export function ricordiDaConfrontare(rows: Array<{
  id: string; company_id: string; persona_key: string; user_id: string | null;
  content: string; enabled: boolean; expires_at?: string | null;
}>, now = Date.now()) {
  const indice = new Map<string,string>();
  const risultati = new Set<string>();
  for (const r of rows) {
    if (!r.enabled || (r.expires_at && Date.parse(r.expires_at) <= now)) continue;
    const testo = chiaveRicordo(r.content);
    const modello = stile(testo)?.[0] ?? testo
      .replace(/^(?:senza|con|non usare|usa|evita) (emoji|emoticon)$/, "stile:emoji")
      .replace(/^testi (brevi|lunghi)$/, "stile:lunghezza")
      .replace(/^tono (formale|informale)$/, "stile:formalita")
      .replace(/\d+(?:[.,]\d+)?/g, "#");
    const k = JSON.stringify([r.company_id,r.persona_key,r.user_id,modello]);
    const precedente = indice.get(k);
    if (precedente) {
      risultati.add(precedente);
      risultati.add(r.id);
    }
    indice.set(k,r.id);
  }
  return risultati;
}

export function preferenzaRipetuta(messages: Array<{role:string;content:string}>) {
  const viste = new Map<string,string>();
  for (const msg of messages.slice().reverse()) {
    if (msg.role !== "user") continue;
    const testo = msg.content.trim();
    if (testo.length > 240 || !/^(preferisco |vorrei sempre |da ora in poi |evita di |non usare )/i.test(testo)) continue;
    // Match punctuation variants only. Keep the original text for manual review.
    const chiave = chiaveRicordo(testo).replace(/[.!]+$/u, "").trim();
    if (viste.has(chiave)) return viste.get(chiave)!;
    viste.set(chiave,testo);
  }
  return null;
}

type Turno = {role:string;content:string | null; richiamati?:number | string | null; giudizio?:string | boolean | null};
function stile(s:string) {
  const frase=chiaveRicordo(s).replace(/[.!]+$/,"").replace(/^(?:preferisco |usa |vorrei )?(?:un |il )?/,"");
  if (/^tono (formale|informale|tecnico|professionale|diretto|amichevole)$/.test(frase)) return ["tono",frase];
  if (/^testi (brevi|lunghi)$/.test(frase)) return ["lunghezza",frase];
  if (/^(senza|con|non usare|evita|usa) (emoji|emoticon)$/.test(frase) || /^(emoji|emoticon)$/.test(frase))
    return ["emoji",/^(senza|non usare|evita)/.test(frase)?"senza emoji":"con emoji"];
  return null;
}

// Only explicit user corrections in this conversation, never model or tool output.
export function correzioni(turni:Turno[]) {
  const ultime=new Map<string,string>();
  for (const m of turni) {
    if(m.role!=="user" || !m.content || m.content.length>120) continue;
    const match=m.content.trim().match(/^(?:correzione:|rettifica:|da ora in poi[,:]?|preferisco)\s+(.+)$/i);
    const regola=match && stile(match[1]);
    if(regola) ultime.set(regola[0],regola[1]);
  }
  return ultime;
}

export function senzaConflitti<T extends {content:string}>(rows:T[], override=new Map<string,string>()) {
  const valori=new Map<string,Set<string>>();
  for(const r of rows){
    const pair=stile(r.content);
    if(!pair) continue;
    const set=valori.get(pair[0]) ?? new Set<string>();
    set.add(pair[1]);
    valori.set(pair[0],set);
  }
  return rows.filter(r=>{
    const pair=stile(r.content);
    return !pair || (override.has(pair[0]) ? override.get(pair[0])===pair[1] : valori.get(pair[0])?.size===1);
  });
}

// Count explicit judgments on replies with selected memories. No inferred satisfaction.
export function esitiMemoria(turni:Turno[]) {
  let risposte=0, utili=0, inutili=0;
  for(const m of turni){
    if(m.role!=="assistant" || !(Number(m.richiamati)>0)) continue;
    risposte++;
    if(m.giudizio===true || m.giudizio==="true") utili++;
    if(m.giudizio===false || m.giudizio==="false") inutili++;
  }
  return {risposte,utili,inutili};
}
