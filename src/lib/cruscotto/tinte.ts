/**
 * I colori delle dashboard (23/12/2026): sei tinte in ordine fisso, scelte perché due vicine si
 * distinguano anche da chi è daltonico, nel tema chiaro e in quello scuro. I valori stanno in
 * `styles/cruscotti.css`. Verde, giallo e rosso non ci sono: dicono solo come va un numero.
 */
import type { IdScheda } from "@/lib/cruscotto/pannelli";

export type Tinta = "blu" | "arancio" | "acqua" | "oro" | "rosa" | "cielo";
export const TINTE: readonly Tinta[] = ["blu", "arancio", "acqua", "oro", "rosa", "cielo"];

export const coloreTinta = (tinta: Tinta) => `var(--tinta-${tinta})`;

/** Ogni area si riconosce dal colore: la sua scheda e il suo «In sintesi». */
export const TINTA_SCHEDA: Record<IdScheda, Tinta> = {
  economico: "acqua", operativo: "arancio", marketing: "rosa", "call-center": "cielo",
};

/** Lo stesso argomento ha lo stesso colore dappertutto: nel riquadro, nel grafico, nella legenda. */
export const TINTA_DI = {
  acquisito: "blu", contratti: "blu", commesse: "blu", ritardi: "blu",
  incassato: "acqua", soldi: "acqua", presenti: "acqua", squadra: "acqua",
  lavori: "arancio", chiamate: "arancio", uscite: "arancio",
  daFare: "oro", scaduto: "oro", opportunita: "oro", preventivi: "oro",
  lead: "rosa", contatti: "rosa", consegne: "rosa", margine: "rosa",
  appuntamenti: "cielo", indicatori: "cielo",
} as const satisfies Record<string, Tinta>;

/**
 * Il colore è della voce, non del posto in classifica: chi resta visibile tiene il suo, chi arriva
 * prende il primo che nessuno sta usando.
 */
export function assegnaTinte(visibili: readonly string[], gia: ReadonlyMap<string, Tinta>): Map<string, Tinta> {
  const esito = new Map<string, Tinta>();
  const usate = new Set<Tinta>();
  for (const nome of visibili) {
    const sua = gia.get(nome);
    if (sua && !usate.has(sua)) { esito.set(nome, sua); usate.add(sua); }
  }
  for (const nome of visibili) {
    if (esito.has(nome)) continue;
    const libera = TINTE.find((t) => !usate.has(t)) ?? TINTE[esito.size % TINTE.length];
    esito.set(nome, libera);
    usate.add(libera);
  }
  return esito;
}
