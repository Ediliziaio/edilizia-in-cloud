/**
 * Il bot ha appena chiesto un campo obbligatorio dell'azienda (campi_obbligatori_mancanti,
 * 10/12/2026) e aspetta la risposta nel PROSSIMO messaggio. Separato apposta da
 * `bot_conferma` (botOperativoConferme.ts): quello è "Sì/No a un'azione", questo è "un
 * valore per una chiave precisa". Mischiarli avrebbe fatto passare la risposta dentro
 * `confirmationReplyMatches`, scritto per i bottoni Sì/No, con il rischio di romperlo per
 * bolle, scontrini, preventivi e segnalazioni — tutto quello che oggi già funziona.
 *
 * Scade dopo 10 minuti: più breve dei 30 di bot_conferma, perché qui la domanda è
 * una sola parola di seguito alla conferma del rapportino, non un'azione lasciata a metà.
 */

export interface CampoAtteso {
  /** crea_rapportino o aggiungi_attivita_rapportino: l'unico strumento da richiamare. */
  azione: "crea_rapportino" | "aggiungi_attivita_rapportino";
  chiave: string;
  tipo: string;
  opzioni?: string[];
  /** Gli argomenti esatti che hanno fatto scattare il blocco: si richiamano con la chiave in più. */
  parametri: Record<string, unknown>;
  chiesta_il: string;
  numero_id?: string;
}

export const VALIDITA_CAMPO_ATTESO_MS = 10 * 60 * 1000;

function record(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function recente(iso: unknown, adesso: Date): boolean {
  const t = typeof iso === "string" ? Date.parse(iso) : NaN;
  const age = adesso.getTime() - t;
  return Number.isFinite(t) && age >= 0 && age <= VALIDITA_CAMPO_ATTESO_MS;
}

/** null se mancante, scaduto o malformato: in quel caso si procede come se non ci fosse. */
export function leggiCampoAtteso(stateData: unknown, adesso: Date): CampoAtteso | null {
  const s = record(stateData);
  const c = s ? record(s.bot_campo_atteso) : null;
  if (!c || !recente(c.chiesta_il, adesso)) return null;
  if ((c.azione !== "crea_rapportino" && c.azione !== "aggiungi_attivita_rapportino") ||
    typeof c.chiave !== "string" || !c.chiave || typeof c.tipo !== "string" || !c.tipo || !record(c.parametri)) return null;
  const opzioni = c.opzioni;
  if (opzioni !== undefined && (!Array.isArray(opzioni) || opzioni.some((o) => typeof o !== "string"))) return null;
  return {
    azione: c.azione, chiave: c.chiave, tipo: c.tipo, parametri: record(c.parametri)!, chiesta_il: String(c.chiesta_il),
    ...(Array.isArray(opzioni) ? { opzioni: opzioni as string[] } : {}),
    ...(typeof c.numero_id === "string" ? { numero_id: c.numero_id } : {}),
  };
}

const SI = ["si", "sì", "s", "yes", "y", "true", "vero", "ok", "1"];
const NO = ["no", "n", "false", "falso", "0"];
/** Le stesse parole con cui si annulla una conferma normale (botOperativoConferme.ts): se la persona
 * scrive così invece di rispondere, meglio lasciare decidere il modello che forzare una risposta a caso. */
const ANNULLA = /^(no|n|annulla|annullo|non lo so|non so|non saprei|lascia stare|lascia così|ferma|stop|boh)$/i;

/**
 * Prova a leggere il valore dalla risposta a voce libera, secondo il tipo del campo.
 * undefined se il testo non sembra una risposta a QUESTA domanda: si lascia decidere al modello,
 * invece di forzare un valore indovinato nel rapportino (peggio di chiedere di nuovo).
 */
export function valoreDaCampoAtteso(testo: string, tipo: string, opzioni?: string[]): string | number | boolean | undefined {
  const t = testo.trim();
  if (!t || ANNULLA.test(t)) return undefined;
  if (tipo === "number") {
    const m = /-?\d+(?:[.,]\d+)?/.exec(t);
    if (!m) return undefined;
    const n = Number(m[0].replace(",", "."));
    return Number.isFinite(n) ? n : undefined;
  }
  if (tipo === "boolean") {
    const parola = t.toLowerCase().replace(/[.!?]+$/g, "").split(/\s+/)[0];
    if (SI.includes(parola)) return true;
    if (NO.includes(parola)) return false;
    return undefined;
  }
  if (tipo === "select") {
    const scelta = opzioni?.find((o) => t.toLowerCase().includes(o.toLowerCase()) || o.toLowerCase().includes(t.toLowerCase()));
    return scelta;
  }
  // text/textarea/date: il messaggio intero, così com'è.
  return t;
}
