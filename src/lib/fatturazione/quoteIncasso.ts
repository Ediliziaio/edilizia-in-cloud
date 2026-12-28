import { numeroScritto } from "@/lib/parseDecimalIT";

export interface CommessaIncasso {
  ordine_id: string;
  nome: string;
  totale: number;
  incassato: number;
}

export interface QuotaIncasso {
  ordine_id: string;
  centesimi: number;
}

export type DisponibilitaQuoteIncasso =
  | { richiedeQuote: false }
  | { richiedeQuote: true; daVerificare: boolean; commesse: CommessaIncasso[] };

/** Fail closed if the server response is incomplete or inconsistent. */
export function leggiDisponibilitaQuoteIncasso(dati: unknown): DisponibilitaQuoteIncasso {
  if (!dati || typeof dati !== "object") throw new Error("Ripartizione dell'incasso non disponibile.");
  const risposta = dati as Record<string, unknown>;
  if (risposta.richiede_quote === false) return { richiedeQuote: false };
  if (risposta.richiede_quote !== true || typeof risposta.da_verificare !== "boolean" || !Array.isArray(risposta.quote)) {
    throw new Error("Ripartizione dell'incasso non disponibile.");
  }
  const commesse = risposta.quote.map((q: unknown): CommessaIncasso => {
    if (!q || typeof q !== "object") throw new Error("Ripartizione dell'incasso non disponibile.");
    const r = q as Record<string, unknown>;
    const totale = Number(r.totale);
    const incassato = Number(r.incassato);
    if (typeof r.ordine_id !== "string" || !r.ordine_id || typeof r.nome !== "string" || !r.nome ||
        r.totale == null || r.incassato == null || !Number.isFinite(totale) || !Number.isFinite(incassato) ||
        totale <= 0 || incassato < 0 || incassato > totale) {
      throw new Error("Ripartizione dell'incasso non disponibile.");
    }
    return { ordine_id: r.ordine_id, nome: r.nome, totale, incassato };
  });
  if (!risposta.da_verificare && (commesse.length === 0 || new Set(commesse.map((c) => c.ordine_id)).size !== commesse.length)) {
    throw new Error("Ripartizione dell'incasso non disponibile.");
  }
  return { richiedeQuote: true, daVerificare: risposta.da_verificare, commesse };
}

/** Parse a user-entered euro amount («1.250», «1.250,50») without rounding fractional cents. */
export function leggiCentesimiIncasso(testo: string): number | null {
  const scritto = String(numeroScritto(testo));
  if (!/^\d+(?:\.\d{1,2})?$/.test(scritto)) return null;
  const [interi, decimali = ""] = scritto.split(".");
  const valore = Number(interi) * 100 + Number(decimali.padEnd(2, "0"));
  return Number.isSafeInteger(valore) ? valore : null;
}

/** The same amount for its field: `null` when empty, `NaN` when it is not an amount in euros and cents. */
export const leggiCampoIncasso = (testo: string): number | null =>
  testo.trim() ? leggiCentesimiIncasso(testo) ?? Number.NaN : null;

export function verificaQuoteIncasso(
  commesse: CommessaIncasso[],
  importi: Record<string, string>,
  totaleCentesimi: number,
): { quote: QuotaIncasso[]; valido: boolean; assegnato: number } {
  const ids = new Set(commesse.map((c) => c.ordine_id));
  if (ids.size !== commesse.length || !Number.isSafeInteger(totaleCentesimi) || totaleCentesimi <= 0) {
    return { quote: [], valido: false, assegnato: 0 };
  }
  // Una commessa sola: non c'è niente da ripartire, l'incasso è tutto suo. Finché il campo restava vuoto
  // «Registra incasso» rimaneva spento senza dire perché (28/12/2026).
  if (commesse.length === 1) {
    const [unica] = commesse;
    const disponibile = Math.round((unica.totale - unica.incassato) * 100);
    return { quote: [{ ordine_id: unica.ordine_id, centesimi: totaleCentesimi }], valido: totaleCentesimi <= disponibile, assegnato: totaleCentesimi };
  }
  let valido = !Object.entries(importi).some(([id, valore]) => !ids.has(id) && valore.trim() !== "");
  let assegnato = 0;
  const quote: QuotaIncasso[] = [];
  for (const commessa of commesse) {
    const testo = importi[commessa.ordine_id]?.trim() ?? "";
    if (!testo) continue;
    const valore = leggiCentesimiIncasso(testo);
    const disponibile = Math.round((commessa.totale - commessa.incassato) * 100);
    if (valore === null || valore <= 0 || !Number.isSafeInteger(disponibile) || valore > disponibile) {
      valido = false;
      continue;
    }
    assegnato += valore;
    quote.push({ ordine_id: commessa.ordine_id, centesimi: valore });
  }
  return { quote, valido: valido && Number.isSafeInteger(assegnato) && assegnato === totaleCentesimi, assegnato };
}
