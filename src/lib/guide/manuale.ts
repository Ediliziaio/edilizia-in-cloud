import { raggruppaPerArea } from "./aree";
import { guideDiTuttiIGiorni } from "./categorie";

export interface Capitolo<T> { id: string; titolo: string; testo: string; parte: string; lezioni: T[] }

export const PARTI = ["I lavori di tutti i giorni", "Pagina per pagina, come nel menu"] as const;

/** Il manuale: prima i lavori di tutti i giorni, poi il resto area per area. Ogni guida compare una volta sola. */
export function capitoliManuale<T extends { id: string; percorso: string }>(guide: T[]): Capitolo<T>[] {
  const giorni = guideDiTuttiIGiorni(guide).map(c => ({ id: c.id, titolo: c.titolo, testo: c.testo as string, parte: PARTI[0], lezioni: c.guide }));
  const gia = new Set(giorni.flatMap(c => c.lezioni.map(g => g.id)));
  const aree = raggruppaPerArea(guide.filter(g => !gia.has(g.id)))
    .map(a => ({ id: "area:" + a.titolo, titolo: a.titolo, testo: a.pagine.map(p => p.titolo).join(", "), parte: PARTI[1], lezioni: a.pagine.flatMap(p => p.guide) }));
  return [...giorni, ...aree];
}
