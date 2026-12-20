/**
 * Lead Scraper → Registro Imprese (openapi.it): cosa ha scritto l'utente nel campo
 * di ricerca. Senza Deno né rete: lo usano la edge `lead-scraper` e la pagina, che
 * mostra in anticipo come verrà letta la ricerca.
 *
 * Prima ogni testo che cominciava con due cifre diventava un codice ATECO:
 * - le P.IVA (04192420166, 01881340937) cercavano l'ATECO «04192420166» → 0 risultati;
 * - «IT01881340937» finiva nella ricerca per nome → 0 risultati;
 * - «46 GOLD SOCIETA' …» diventava ATECO 46 e il nome si perdeva: 20 grossisti a caso.
 * Le sei ricerche a vuoto del 17/06 e del 30/09/2026 sono tutte di questo tipo.
 */

export type RicercaRegistro =
  | { tipo: "piva"; valore: string }
  | { tipo: "ateco"; valore: string }
  | { tipo: "nome"; valore: string }
  | { tipo: "vuota"; valore: "" };

/** Codice ATECO: 2 cifre, poi fino a 4 in gruppi (41 · 4332 · 43.32 · 43.32.02). */
const ATECO = /^\d{2}(?:\.?\d{1,2}){0,2}$/;

/** P.IVA italiana con o senza «IT» davanti, anche con spazi o punti in mezzo. */
export function pivaDa(testo: string): string | null {
  const t = testo.trim().toUpperCase().replace(/^IT/, "").replace(/[\s.\-]/g, "");
  return /^\d{11}$/.test(t) ? t : null;
}

/** Controllo della cifra finale della P.IVA (algoritmo di Luhn sulle 11 cifre). */
export function pivaValida(piva: string): boolean {
  if (!/^\d{11}$/.test(piva)) return false;
  let s = 0;
  for (let i = 0; i < 11; i++) {
    let c = Number(piva[i]);
    if (i % 2 === 1) { c *= 2; if (c > 9) c -= 9; }
    s += c;
  }
  return s % 10 === 0;
}

export function interpretaRicercaRegistro(testo: string): RicercaRegistro {
  const t = testo.trim();
  if (!t) return { tipo: "vuota", valore: "" };
  const piva = pivaDa(t);
  if (piva) return { tipo: "piva", valore: piva };
  if (ATECO.test(t)) return { tipo: "ateco", valore: t.replace(/\./g, "") };
  return { tipo: "nome", valore: t };
}

/** Una riga per la pagina: come verrà letta la ricerca, prima di lanciarla. */
export function descriviRicercaRegistro(r: RicercaRegistro): string {
  switch (r.tipo) {
    case "piva": return pivaValida(r.valore)
      ? `P.IVA ${r.valore}: cerco quell'azienda`
      : `P.IVA ${r.valore}: la cifra di controllo non torna, controlla il numero`;
    case "ateco": return `ATECO ${r.valore}: tutte le imprese con quel codice`;
    case "nome": return `Nome: imprese che si chiamano «${r.valore}»`;
    default: return "";
  }
}
