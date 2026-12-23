/**
 * I colori delle dashboard (23/12/2026): cinque tinte in ordine fisso, scelte perché due vicine si
 * distinguano anche da chi è daltonico, nel tema chiaro e in quello scuro. I valori stanno in
 * `styles/cruscotti.css`. Verde, giallo e rosso non ci sono: dicono solo come va un numero.
 * Niente rosa e niente viola: non piacciono a chi usa l'app.
 */
import type { IdScheda } from "@/lib/cruscotto/pannelli";

export type Tinta = "blu" | "arancio" | "cielo" | "oro" | "acqua";
export const TINTE: readonly Tinta[] = ["blu", "arancio", "cielo", "oro", "acqua"];

export const coloreTinta = (tinta: Tinta) => `var(--tinta-${tinta})`;
/** Le voci minori messe insieme, e quelle senza un nome: grigie, non rubano un colore a nessuno. */
export const GRIGIO_ALTRE = "hsl(var(--muted-foreground) / 0.5)";
export const GRIGIO_SENZA = "hsl(var(--muted-foreground) / 0.25)";

/** Ogni area si riconosce dal colore: la sua scheda e il suo «In sintesi». */
export const TINTA_SCHEDA: Record<IdScheda, Tinta> = {
  economico: "acqua", operativo: "arancio", marketing: "cielo", "call-center": "blu",
};

/** Lo stesso argomento ha lo stesso colore dappertutto: nel riquadro, nel grafico, nella legenda. */
export const TINTA_DI = {
  acquisito: "blu", contratti: "blu", commesse: "blu", consegne: "blu", presenti: "blu",
  incassato: "acqua", soldi: "acqua", appuntamenti: "acqua", squadra: "acqua",
  lavori: "arancio", chiamate: "arancio", uscite: "arancio", indicatori: "arancio",
  daFare: "oro", scaduto: "oro", ritardi: "oro", opportunita: "oro", preventivi: "oro",
  lead: "cielo", contatti: "cielo", margine: "cielo",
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
