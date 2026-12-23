import { areaFissiMq, ingombriRadianti, intervalliLiberi, type ElementoRadiante } from "./ostacoliRadianti.ts";
export { eArredoFissoRadiante } from "./ostacoliRadianti.ts";
import { areaPoligono, contornoIncrociato } from "./geometria.ts";
import { eAmbienteInterno, PASSO_RADIANTE_CM, type Punto, type ZonaRadiante } from "./modello.ts";

interface LocaleRadiante {
  id: string;
  destinazione: string;
  aperto?: boolean;
  contorno: Punto[];
}

/** Arancio chiaro: la serpentina riempie la stanza e non deve coprire muri e altre reti. */
export const COLORE_RADIANTE = "#e08a3c";

export function superficiePerRadiante(locale: LocaleRadiante): number {
  if (!eAmbienteInterno(locale) || locale.contorno.length < 3 || contornoIncrociato(locale.contorno)) return 0;
  return areaPoligono(locale.contorno) / 10_000;
}

/** Sviluppo geometrico senza i collegamenti al collettore e senza sfrido. */
export function misuraZonaRadiante(locale: LocaleRadiante, zona: ZonaRadiante, ostacoli: Punto[][] = []) {
  const superficieLocaleMq = superficiePerRadiante(locale);
  const superficieMq = Math.max(0, superficieLocaleMq - zona.superficieEsclusaMq - areaFissiMq(locale.contorno, ostacoli));
  const tuboM = superficieMq / (zona.passoCm / 100);
  return { superficieLocaleMq, superficieMq, tuboM };
}

export function zoneRadianti<L extends LocaleRadiante>(stato: {
  locali: L[];
  elementi?: readonly ElementoRadiante[];
  pavimentoRadiante?: ZonaRadiante[];
}) {
  if (!stato.pavimentoRadiante?.length) return [];
  const ingombri = stato.pavimentoRadiante.some(z => z.escludiArrediFissi) ? ingombriRadianti(stato.elementi ?? []) : [];
  const locali = new Map(stato.locali.map(l => [l.id, l]));
  return stato.pavimentoRadiante.flatMap(zona => {
    const locale = locali.get(zona.localeId);
    if (!locale || !Number.isFinite(zona.passoCm) || zona.passoCm < PASSO_RADIANTE_CM.min ||
      zona.passoCm > PASSO_RADIANTE_CM.max || !Number.isFinite(zona.superficieEsclusaMq) || zona.superficieEsclusaMq < 0) return [];
    const xs=locale.contorno.map(p=>p.x), ys=locale.contorno.map(p=>p.y);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const ostacoli = zona.escludiArrediFissi ? ingombri.filter(o => !o.every(p=>p.x<minX) && !o.every(p=>p.x>maxX) && !o.every(p=>p.y<minY) && !o.every(p=>p.y>maxY)) : [];
    const misure = misuraZonaRadiante(locale, zona, ostacoli);
    return misure.superficieMq > 0 ? [{ zona, locale, ostacoli, ...misure }] : [];
  });
}

/** Tratteggio della zona in pianta, senza attribuire alle fasce la posizione delle tubazioni. */
export function fasceRadianti(contorno: Punto[], passoCm: number, ostacoli: Punto[][] = []): Array<[Punto, Punto]> {
  if (contorno.length < 3 || !Number.isFinite(passoCm) || passoCm <= 0) return [];
  const ordinate = contorno.map(p => p.y);
  const minimo = Math.min(...ordinate), altezza = Math.max(...ordinate) - minimo;
  if (!Number.isFinite(altezza) || altezza <= 0) return [];
  const numero = Math.min(36, Math.max(1, Math.floor(altezza / passoCm)));
  const distanza = numero === 1 ? altezza : Math.max(passoCm, altezza / 36);
  const inizio = minimo + (altezza - distanza * (numero - 1)) / 2;
  const fasce: Array<[Punto, Punto]> = [];
  for (let i = 0; i < numero; i++) {
    const y = inizio + i * distanza;
    for (const [sinistra,destra] of intervalliLiberi(contorno,ostacoli,y)) {
      const rientro = Math.min(3, (destra-sinistra)/8);
      if (rientro > 0) fasce.push([{ x: sinistra+rientro, y },{ x: destra-rientro, y }]);
    }
  }
  return fasce;
}
