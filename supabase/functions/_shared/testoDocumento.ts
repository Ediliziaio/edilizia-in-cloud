import { testoPerPdf } from "./testoPerPdf.ts";

/**
 * Il testo dei documenti operativi (ordini, rapportini, rendiconti), 22/12/2026.
 *
 * Simboli ed emoji li sistema `testoPerPdf`. In più qui passano i testi scritti dagli operai, anche in arabo o in
 * cirillico: i caratteri di serie dei PDF non li hanno, e `testoPerPdf` toglierebbe la frase intera senza dirlo.
 * Una lettera non latina diventa «?»: chi legge il PDF vede che lì c'era qualcosa.
 */
export function testoDocumento(valore: string): string {
  return testoPerPdf(valore.normalize("NFC").replace(/[^\x00-\xFF]/gu, (ch) =>
    /\p{L}/u.test(ch) && !/\p{Script=Latin}/u.test(ch) ? "?" : ch));
}

/** Lo stesso su tutti i testi di un oggetto; immagini incorporate e indirizzi web restano com'erano. */
export function testiDocumento<T>(valore: T): T {
  if (typeof valore === "string")
    return (/^(data:|https?:\/\/)/.test(valore) ? valore : testoDocumento(valore)) as unknown as T;
  if (Array.isArray(valore)) return valore.map((v) => testiDocumento(v)) as unknown as T;
  if (valore && typeof valore === "object" && Object.getPrototypeOf(valore) === Object.prototype)
    return Object.fromEntries(Object.entries(valore).map(([k, v]) => [k, testiDocumento(v)])) as T;
  return valore;
}
