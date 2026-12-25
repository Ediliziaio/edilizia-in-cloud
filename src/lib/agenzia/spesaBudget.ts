/**
 * Spesa del periodo giorno per giorno, sommata (revisione del 18/12, D18): la linea che sale contro
 * il budget del mese. I giorni che devono ancora venire non hanno un punto: la linea si ferma a oggi.
 */
import { giornoIso } from "@/lib/periodoReport";

export interface GiornoSpesa { giorno: string; meta: number | string; google: number | string; altro: number | string }
export interface PuntoSpesa { giorno: string; delGiorno: number; cumulata: number | null }

export function spesaCumulata(giorni: readonly GiornoSpesa[], oggi = new Date()) {
  const fino = giornoIso(oggi);
  let somma = 0;
  const punti: PuntoSpesa[] = giorni.map((g) => {
    const delGiorno = (Number(g.meta) || 0) + (Number(g.google) || 0) + (Number(g.altro) || 0);
    if (g.giorno > fino) return { giorno: g.giorno, delGiorno: 0, cumulata: null };
    somma += delGiorno;
    return { giorno: g.giorno, delGiorno, cumulata: somma };
  });
  return { punti, totale: somma };
}

/** Il budget è del mese: vale come linea solo se il periodo è un mese intero o il mese in corso. */
export function periodoDiUnMese(dal: string, al: string): boolean {
  return dal.endsWith("-01") && dal.slice(0, 7) === al.slice(0, 7);
}
