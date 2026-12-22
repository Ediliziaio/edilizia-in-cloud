/** Raggruppamento delle bolle della Mappa CRM: nessuna copre un'altra. */

export interface DaRaggruppare { x: number; y: number; n: number }
export interface Gruppo<T> { seme: T; membri: T[]; n: number }

/**
 * Unisce ciò che sullo schermo cade a meno di `distanza` pixel. La bolla resta dove
 * sta l'elemento più grande: usando la media, due gruppi vicini tornavano a toccarsi.
 */
export function raggruppa<T extends DaRaggruppare>(elementi: T[], distanza: number): Gruppo<T>[] {
  const gruppi: Gruppo<T>[] = [];
  for (const e of [...elementi].sort((a, b) => b.n - a.n)) {
    let vicino: Gruppo<T> | null = null;
    let minima = distanza * distanza;
    for (const g of gruppi) {
      const d = (g.seme.x - e.x) ** 2 + (g.seme.y - e.y) ** 2;
      if (d < minima) { minima = d; vicino = g; }
    }
    if (vicino) { vicino.membri.push(e); vicino.n += e.n; }
    else gruppi.push({ seme: e, membri: [e], n: e.n });
  }
  return gruppi;
}

/** Diametro della bolla in pixel: cresce piano e non supera la distanza minima fra bolle. */
export const diametroBolla = (n: number) => Math.round(Math.min(50, 24 + Math.log10(Math.max(1, n)) * 7));
