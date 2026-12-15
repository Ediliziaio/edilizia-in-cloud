// La RPC filtra prima per autorizzazioni, utente, azienda e assistente.
const parole = (s: string) => new Set(s.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []);
export const chiaveRicordo = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function selezionaRicordi<T extends { id: string; content: string; memory_type?: string; source?: string }>(
  candidati: T[], domanda: string,
): T[] {
  const termini = parole(domanda);
  const visti = new Set<string>();
  return candidati.map(r => {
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
    const modello = testo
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
  const viste = new Set<string>();
  for (const msg of messages) {
    if (msg.role !== "user") continue;
    const testo = msg.content.trim();
    if (testo.length > 240 || !/^(preferisco |vorrei sempre |da ora in poi |evita di |non usare )/i.test(testo)) continue;
    // Match punctuation variants only. Keep the original text for manual review.
    const chiave = chiaveRicordo(testo).replace(/[.!]+$/u, "").trim();
    if (viste.has(chiave)) return testo;
    viste.add(chiave);
  }
  return null;
}
