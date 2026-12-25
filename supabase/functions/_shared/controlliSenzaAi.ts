/**
 * Controlli sulle righe lette che non chiamano l'AI e non costano niente (25/12/2026).
 *
 * Un PDF digitale ha i numeri già scritti dentro: un prezzo letto che nel testo non c'è è un errore di lettura,
 * oppure un conto fatto dal modello. In entrambi i casi lo guarda una persona. Non si corregge niente da soli.
 */
import { verificaPiva } from "./controlliDocumento.ts";
import { MAX_PAGINE_TESTO } from "./documentoTestoPrima.ts";
import { estraiPagineTestoTabella } from "./pdfExtraction.ts";

export interface ValoreLetto { riga: string; valore: number }
export interface ControlliRighe {
  importi_da_verificare?: ValoreLetto[];
  codici_prezzi_diversi?: string[];
  righe_senza_prezzo?: number;
  codici_fiscali_errati?: string[];
}

const chiave = (n: number) => Math.abs(n).toFixed(4);

/** Ogni numero del testo, letto all'italiana e all'inglese: serve sapere se c'è, non decidere quale dei due sia. */
export function numeriNelTesto(testo: string): Set<string> {
  const trovati = new Set<string>();
  const aggiungi = (s: string) => { const n = Number(s); if (Number.isFinite(n)) trovati.add(chiave(n)); };
  for (const [t] of testo.matchAll(/\d+(?:[.,'’]\d+)*|\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?/g)) {
    aggiungi(t.replace(/[.'’]/g, "").replace(",", "."));
    aggiungi(t.replace(/[,'’]/g, ""));
  }
  for (const [t] of testo.matchAll(/\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?/g)) aggiungi(t.replace(/\s/g, "").replace(",", "."));
  return trovati;
}

/** I valori assenti dal testo. `null` = testo non affidabile (caratteri codificati male): non si accusa mezza lettura. */
export function valoriAssenti(valori: ValoreLetto[], testo: string): ValoreLetto[] | null {
  if (!valori.length) return [];
  const numeri = numeriNelTesto(testo);
  const assenti = valori.filter((v) => !numeri.has(chiave(v.valore)));
  return assenti.length * 2 > valori.length ? null : assenti;
}

/** Il testo di TUTTE le pagine, o `null`: con una pagina fotografata un numero assente non prova niente. */
export async function testoPerControllo(bytes: Uint8Array, pagine?: number | null): Promise<string | null> {
  // Oltre il tetto il testo non sarebbe completo: inutile leggerne una parte e buttarla.
  if (pagine && pagine > MAX_PAGINE_TESTO) return null;
  try {
    const e = await estraiPagineTestoTabella(bytes, MAX_PAGINE_TESTO, 400_000);
    if (!e.pagine.length || e.illeggibili.length || e.ispezionate !== e.totale) return null;
    return e.pagine.map((p) => p.testo).join("\n");
  } catch {
    return null;
  }
}

/** Codice fiscale di 16 caratteri: l'ultimo è di controllo (vale anche con le lettere al posto delle cifre). */
export function codiceFiscaleValido(v: string): boolean {
  if (!/^[A-Z0-9]{15}[A-Z]$/.test(v)) return false;
  const dispari = [1, 0, 5, 7, 9, 13, 15, 17, 19, 21, 2, 4, 18, 20, 11, 3, 6, 8, 12, 14, 16, 10, 22, 25, 24, 23];
  let somma = 0;
  for (let i = 0; i < 15; i++) {
    const n = /\d/.test(v[i]) ? Number(v[i]) : v.charCodeAt(i) - 65;
    somma += i % 2 === 0 ? dispari[n] : n;
  }
  return v.charCodeAt(15) - 65 === somma % 26;
}

/** Partita IVA o codice fiscale con una cifra letta male. Vuoto ed estero non si giudicano. */
export function codiceFiscaleErrato(v: unknown): boolean {
  const s = String(v ?? "").replace(/[\s.-]/g, "").toUpperCase();
  if (!s) return false;
  return s.length === 16 ? !codiceFiscaleValido(s) : verificaPiva(s) === "non_valida";
}
