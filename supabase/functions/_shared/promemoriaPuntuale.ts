/**
 * Promemoria di un appuntamento che dicono il vero nel momento in cui partono.
 *
 * 29/12/2026, Solaria: videocall il 29 alle 22:00, promemoria «24 ore prima» = 28 alle 22:00,
 * fuori dalla fascia 8-20. È partito il 29 alle 8:07 dicendo «di domani». Negli stessi giorni
 * altri tre sono partiti per appuntamenti annullati (l'attesa si salta) o già passati.
 *
 * Logica pura: l'ora arriva da fuori.
 */

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno",
  "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const ANNULLATI = ["cancelled", "canceled", "annullato"];

/** Quanto prima della chiusura parte un promemoria anticipato: il tempo di smaltire la coda. */
export const MARGINE_CHIUSURA_MIN = 30;

const NUMERI: Record<string, number> = { un: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6 };
const VARIABILE = /\{\{\s*(?:appuntamento\.|appointment\.|ora\b|giorno\b|data\b)/i;
const DOMANI = /(?<![\p{L}])(di\s+)?domani(?![\p{L}])/giu;
const TRA = /(?<![\p{L}])(?:tra|fra)\s+(?:(un\s+quarto\s+d['’]ora)|(mezz['’]?\s?ora)|(poco)|(un['’]|\d+|una|due|tre|quattro|cinque|sei)\s*(ora|ore|minuti))(?![\p{L}])/giu;

/** Il testo parla di un appuntamento con parole che scadono («domani», «tra due ore»)? */
export function testoCheScade(testo: string): boolean {
  return VARIABILE.test(testo) && (testo.search(DOMANI) >= 0 || testo.search(TRA) >= 0);
}

export interface AppuntamentoPromemoria {
  /** AAAA-MM-GG, giorno italiano. */
  data: string;
  /** HH:MM, ora italiana. */
  ora: string;
  stato: string | null;
  inizioMs: number;
}

export type EsitoPromemoria =
  | { tipo: "invia"; testo: string }
  | { tipo: "salta"; motivo: string }
  | { tipo: "aspetta"; minuti: number };

const giorniTra = (da: string, a: string) => Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${da}T12:00:00Z`)) / 86_400_000);

export function preparaPromemoria(a: {
  testo: string;
  appuntamento: AppuntamentoPromemoria;
  adessoMs: number;
  /** AAAA-MM-GG di adesso, a Roma. */
  oggi: string;
  /** Minuti dalla mezzanotte di adesso, a Roma. */
  minutiOra: number;
  /** Fascia d'invio del passo; null se il canale non ne ha una. */
  fascia: { inizio: number; fine: number } | null;
  /** false per i modelli approvati da Meta: il testo non si può cambiare. */
  modificabile: boolean;
}): EsitoPromemoria {
  if (!testoCheScade(a.testo)) return { tipo: "invia", testo: a.testo };
  if (ANNULLATI.includes(String(a.appuntamento.stato ?? "").toLowerCase())) return { tipo: "salta", motivo: "appuntamento annullato" };
  const mancano = (a.appuntamento.inizioMs - a.adessoMs) / 60_000;
  if (mancano <= 0) return { tipo: "salta", motivo: "appuntamento già iniziato o passato" };

  // Fuori fascia il testo si scrive all'apertura, non adesso: in coda diventerebbe falso.
  if (a.fascia && a.fascia.inizio < a.fascia.fine && (a.minutiOra < a.fascia.inizio || a.minutiOra >= a.fascia.fine)) {
    const minuti = a.minutiOra < a.fascia.inizio ? a.fascia.inizio - a.minutiOra : 1440 - a.minutiOra + a.fascia.inizio;
    if (minuti >= mancano) return { tipo: "salta", motivo: "l’appuntamento è prima della riapertura della fascia d’invio" };
    return { tipo: "aspetta", minuti: minuti + 1 };
  }

  const giorni = giorniTra(a.oggi, a.appuntamento.data);
  const [, mese, giorno] = a.appuntamento.data.split("-").map(Number);
  const data = `${giorno} ${MESI[mese - 1]}`;
  if (!a.modificabile) {
    return giorni !== 1 && a.testo.search(DOMANI) >= 0
      ? { tipo: "salta", motivo: "il modello dice «domani» ma l’appuntamento non è domani" }
      : { tipo: "invia", testo: a.testo };
  }
  const maiuscola = (originale: string, nuovo: string) =>
    /^\p{Lu}/u.test(originale) ? nuovo[0].toUpperCase() + nuovo.slice(1) : nuovo;
  const quando = giorni === 0 ? "oggi" : giorni === 1 ? "domani" : `il ${data}`;
  const testo = a.testo
    .replace(DOMANI, (tutto, di) => giorni === 1 ? tutto
      : maiuscola(tutto, di ? (giorni === 0 ? "di oggi" : `del ${data}`) : quando))
    .replace(TRA, (tutto, quarto, mezza, poco, n, unita) => {
      const detti = quarto ? 15 : mezza ? 30 : poco ? 60
        : (NUMERI[String(n).toLowerCase().replace(/['’]/, "")] ?? Number(n)) * (/^minuti$/i.test(unita) ? 1 : 60);
      const giusto = poco ? mancano <= detti : Math.abs(mancano - detti) <= 15;
      return giusto ? tutto : maiuscola(tutto, `${quando} alle ${a.appuntamento.ora}`);
    });
  return { tipo: "invia", testo };
}

/**
 * Di quanti minuti anticipare un promemoria che cadrebbe dopo la chiusura della fascia: parte la
 * sera stessa, poco prima della chiusura, e «domani» resta vero. Zero se cade in orario.
 */
export function anticipoEntroLaFascia(minutiBersaglio: number, fascia: { inizio: number; fine: number }): number {
  if (fascia.inizio >= fascia.fine || minutiBersaglio < fascia.fine) return 0;
  return minutiBersaglio - Math.max(fascia.inizio, fascia.fine - MARGINE_CHIUSURA_MIN);
}
