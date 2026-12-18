import { normalizzaCoperturaPsc, type CoperturaPsc } from "./posCoperturaPsc.ts";

export interface VoceComputoPos {
  id: string;
  codice: string;
  titolo: string;
  /** Full source text, separate from the short title used in lists. */
  descrizione_integrale?: string;
  /** No truncated prefix is ever presented as an integral description. */
  descrizione_oltre_limite?: true;
  caratteri_descrizione?: number;
  capitolo: string;
  quantita?: number;
  unita?: string;
}
export interface IdentitaPscSchedaPos {
  id: string;
  revisione: string;
  sha256: string;
}
export interface FontePscSchedaPos extends IdentitaPscSchedaPos {
  estratti: Array<{ pagina: number; testo: string; metodo?: "ocr"; confermato?: boolean }>;
}

export interface FontiSchedaPos {
  standard?: { id: string; versione: number };
  computo?: { id: string; titolo: string; voci: VoceComputoPos[] };
  psc?: FontePscSchedaPos;
  /** Pagine del PSC analizzate quando la scheda è stata proposta. */
  copertura_psc?: CoperturaPsc;
  quesiti?: Array<{ domanda: string; risposta: string }>;
  /** User-declared common execution context; not a technical approval. */
  accorpamento?: { versione: 1; fase: string; zona: string; modalita: string; confermato: true };
}

export const MAX_CARATTERI_DESCRIZIONE_COMPUTO_POS = 20_000;

/** A short legacy title is a display fallback, not proof of a complete source for grouping. */
export function testoIntegraleVoceComputoPos(voce: VoceComputoPos): string | null {
  if (voce.descrizione_oltre_limite !== undefined && typeof voce.descrizione_oltre_limite !== "boolean") return null;
  if (voce.caratteri_descrizione !== undefined && (!Number.isSafeInteger(voce.caratteri_descrizione) || voce.caratteri_descrizione <= 0)) return null;
  if (voce.descrizione_oltre_limite || (voce.caratteri_descrizione ?? 0) > MAX_CARATTERI_DESCRIZIONE_COMPUTO_POS) return null;
  if (voce.caratteri_descrizione !== undefined && voce.caratteri_descrizione !== voce.descrizione_integrale?.length) return null;
  if (voce.descrizione_integrale !== undefined) {
    return typeof voce.descrizione_integrale === "string" && voce.descrizione_integrale.trim()
      && voce.descrizione_integrale.length <= MAX_CARATTERI_DESCRIZIONE_COMPUTO_POS ? voce.descrizione_integrale : null;
  }
  return voce.titolo.trim() && voce.titolo.length < 320 ? voce.titolo : null;
}

/** Deliberately keep numbers, punctuation, accents and negations significant. */
export function chiaveDescrizioneAccorpamentoPos(testo: string | null): string | null {
  return testo === null ? null : testo.trim().toLowerCase().replace(/\s+/g, " ") || null;
}

/** Preserve complete text byte-for-byte; excess is represented explicitly, never sliced. */
export function descrizioneVoceComputoPos(value: unknown): Pick<VoceComputoPos, "descrizione_integrale" | "descrizione_oltre_limite" | "caratteri_descrizione"> {
  const o = value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
  const completa = typeof o.descrizione_integrale === "string" ? o.descrizione_integrale : undefined;
  if (Object.hasOwn(o, "descrizione_oltre_limite") && typeof o.descrizione_oltre_limite !== "boolean")
    throw new Error("Il segnale di descrizione oltre limite ha un formato non valido. Rileggi la fonte.");
  if (Object.hasOwn(o, "caratteri_descrizione") && (typeof o.caratteri_descrizione !== "number" || !Number.isSafeInteger(o.caratteri_descrizione) || o.caratteri_descrizione <= 0))
    throw new Error("Il conteggio dei caratteri della descrizione ha un formato non valido. Rileggi la fonte.");
  const caratteri = typeof o.caratteri_descrizione === "number" && Number.isSafeInteger(o.caratteri_descrizione) && o.caratteri_descrizione > 0 ? o.caratteri_descrizione : undefined;
  if (o.descrizione_oltre_limite === true || (completa?.length ?? 0) > MAX_CARATTERI_DESCRIZIONE_COMPUTO_POS || (caratteri ?? 0) > MAX_CARATTERI_DESCRIZIONE_COMPUTO_POS) {
    return { descrizione_oltre_limite: true, ...(Math.max(completa?.length ?? 0, caratteri ?? 0) > 0 && { caratteri_descrizione: Math.max(completa?.length ?? 0, caratteri ?? 0) }) };
  }
  if (caratteri !== undefined && caratteri !== completa?.length)
    throw new Error("La lunghezza dichiarata della descrizione non coincide con il testo disponibile. Rileggi la fonte completa.");
  // An explicitly invalid new field must not silently become a legacy short title.
  return Object.hasOwn(o, "descrizione_integrale") ? { descrizione_integrale: completa ?? "" } : {};
}

export const chiaveFasePos = (faseId: string) => `fase:${faseId}`;
export const chiaveVoceComputoPos = (computoId: string, voceId: string) => `computo:${computoId}:${voceId}`;

export function chiaviFontiLavorazionePos({ fase_id, fonti_scheda }: { fase_id?: string | null; fonti_scheda?: FontiSchedaPos }) {
  const computo = fonti_scheda?.computo;
  return [
    ...(fase_id ? [chiaveFasePos(fase_id)] : []),
    ...(computo?.voci.map(voce => chiaveVoceComputoPos(computo.id, voce.id)) ?? []),
  ];
}

const oggetto = (v: unknown): Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const testo = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
const array = (v: unknown, max: number) => Array.isArray(v) ? v.slice(0, max).map(oggetto) : [];

export function normalizzaIdentitaPscSchedaPos(v: unknown): IdentitaPscSchedaPos | undefined {
  const o = oggetto(v);
  const id = testo(o.id, 64), revisione = testo(o.revisione, 80), sha256 = testo(o.sha256, 64).toLowerCase();
  return id && revisione && /^[a-f0-9]{64}$/.test(sha256) ? { id, revisione, sha256 } : undefined;
}

export function normalizzaFontiSchedaPos(value: unknown): FontiSchedaPos | undefined {
  const o = oggetto(value);
  const standard = oggetto(o.standard);
  const computo = oggetto(o.computo);
  const psc = oggetto(o.psc);
  const idStandard = testo(standard.id, 64);
  const versione = standard.versione;
  const idComputo = testo(computo.id, 64);
  const identitaPsc = normalizzaIdentitaPscSchedaPos(psc);
  const voci = array(computo.voci, 20).flatMap(v => {
    const id = testo(v.id, 80);
    const titolo = testo(v.titolo, 320);
    if (!id || !titolo) return [];
    return [{
      id, titolo, ...descrizioneVoceComputoPos(v), codice: testo(v.codice, 80), capitolo: testo(v.capitolo, 180),
      ...(typeof v.quantita === "number" && Number.isFinite(v.quantita) ? { quantita: v.quantita } : {}),
      ...(typeof v.unita === "string" ? { unita: testo(v.unita, 24) } : {}),
    }];
  });
  const gruppo = oggetto(o.accorpamento);
  let accorpamento: FontiSchedaPos["accorpamento"];
  if (o.accorpamento !== undefined && o.accorpamento !== null && gruppo.versione !== 1)
    throw new Error("Versione dell’accorpamento non supportata. Aggiorna il gestionale prima di aprire questo gruppo.");
  if (gruppo.versione === 1) {
    // Structural guard only: the proposal builder checks the real catalog and unique match.
    if (!/^[a-z][a-z0-9_-]{0,63}$/.test(idStandard) || typeof standard.id !== "string" || standard.id.trim() !== idStandard
      || typeof versione !== "number" || !Number.isSafeInteger(versione) || versione <= 0)
      throw new Error("Un accorpamento richiede il riferimento a una scheda standard e alla sua versione.");
    const originali = Array.isArray(computo.voci) ? computo.voci : [];
    if (!idComputo || originali.length < 2 || originali.length > 20 || originali.length !== voci.length
      || new Set(voci.map(v => v.id)).size !== voci.length)
      throw new Error("Un accorpamento deve conservare da 2 a 20 fonti distinte dello stesso computo.");
    const contesto = (chiave: string, limite: number) => {
      const valore = gruppo[chiave];
      return typeof valore === "string" && valore.trim().length > 0 && valore.length <= limite ? valore.trim() : null;
    };
    const fase = contesto("fase", 200), zona = contesto("zona", 500), modalita = contesto("modalita", 500);
    if (!fase || !zona || !modalita || gruppo.confermato !== true)
      throw new Error("Indica e conferma fase, zona e modalità comuni prima di accorpare le fonti.");
    if (voci.some(v => typeof v.descrizione_integrale !== "string" || testoIntegraleVoceComputoPos(v) === null))
      throw new Error("Le fonti da accorpare devono avere descrizioni complete. Rileggi quelle incomplete o oltre il limite.");
    if (voci.some(v => v.capitolo.length >= 180))
      throw new Error("Il capitolo delle fonti può essere incompleto. Mantieni le lavorazioni separate.");
    if (new Set(voci.map(v => chiaveDescrizioneAccorpamentoPos(v.capitolo))).size !== 1)
      throw new Error("Le fonti da accorpare devono appartenere allo stesso capitolo del computo.");
    if (new Set(voci.map(v => chiaveDescrizioneAccorpamentoPos(testoIntegraleVoceComputoPos(v)))).size !== 1)
      throw new Error("Le descrizioni integrali delle fonti da accorpare devono coincidere, salvo maiuscole e spazi.");
    accorpamento = { versione: 1, fase, zona, modalita, confermato: true };
  }
  const estratti = array(psc.estratti, 8).flatMap(p => {
    const estratto = testo(p.testo, 450);
    return typeof p.pagina === "number" && Number.isInteger(p.pagina) && p.pagina > 0 && estratto
      ? [{ pagina: p.pagina, testo: estratto, ...(p.metodo === "ocr" ? { metodo: "ocr" as const, confermato: p.confermato === true } : {}) }] : [];
  });
  const quesiti = array(o.quesiti, 8).flatMap(q => {
    const domanda = testo(q.domanda, 260);
    return domanda ? [{ domanda, risposta: testo(q.risposta, 1500) }] : [];
  });
  const copertura = normalizzaCoperturaPsc(o.copertura_psc);
  const fonti: FontiSchedaPos = {
    ...(accorpamento && { accorpamento }),
    ...(idStandard && typeof versione === "number" && Number.isSafeInteger(versione) && versione > 0
      ? { standard: { id: idStandard, versione } } : {}),
    ...(idComputo && voci.length ? { computo: { id: idComputo, titolo: testo(computo.titolo, 200), voci } } : {}),
    ...(identitaPsc && estratti.length ? { psc: { ...identitaPsc, estratti } } : {}),
    ...(copertura ? { copertura_psc: copertura } : {}),
    ...(quesiti.length ? { quesiti } : {}),
  };
  return Object.keys(fonti).length ? fonti : undefined;
}

export function pscSchedaDaRiesaminare(fonte: IdentitaPscSchedaPos | undefined, corrente?: IdentitaPscSchedaPos | null) {
  return !!fonte && (fonte.id !== corrente?.id || fonte.revisione !== corrente.revisione || fonte.sha256 !== corrente.sha256);
}

export const ocrPscDaConfermare = (fonte?: FontePscSchedaPos) =>
  !!fonte?.estratti.some(r => r.metodo === "ocr" && !r.confermato);
