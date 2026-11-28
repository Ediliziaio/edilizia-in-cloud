import { areaPoligono } from "./geometria.ts";
import type { Punto } from "./modello.ts";

const FISSI = new Set([
  "armadio",
  "cucina",
  "cucina_lineare",
  "cucina_angolare",
  "isola_cucina",
  "frigorifero",
  "lavatrice",
  "lavastoviglie",
  "lavabo",
  "wc",
  "bidet",
  "doccia",
  "vasca",
  "pilastro",
  "scala",
  "scala_u",
  "scala_chiocciola",
  "ascensore",
]);
export const eArredoFissoRadiante = (tipo: string) => FISSI.has(tipo);
interface Ingombro {
  tipo: string;
  posizione?: Punto;
  centro?: Punto;
  larghezza?: number;
  profondita?: number;
  rotazione: number;
  stato?: string;
}
export function ingombriRadianti(elementi: readonly Ingombro[]) {
  return elementi.flatMap((e) => {
    const p = e.posizione ?? e.centro;
    if (!p || !eArredoFissoRadiante(e.tipo) || e.stato === "da_demolire" || !e.larghezza || !e.profondita) return [];
    const a = e.rotazione * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), w = e.larghezza / 2, h = e.profondita / 2;
    return [[[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => ({ x: p.x + x * c - y * s, y: p.y + x * s + y * c }))];
  });
}
export type ElementoRadiante = Ingombro;
type Intervallo = [number, number];
/** Sezione orizzontale del poligono, anche concavo, per la regola pari-dispari. */
function intervalli(c: Punto[], y: number): Intervallo[] {
  const xs: number[] = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    if ((a.y > y) !== (b.y > y)) xs.push(a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y));
  }
  xs.sort((a, b) => a - b);
  const tratti: Intervallo[] = [];
  for (let i = 1; i < xs.length; i += 2) tratti.push([xs[i - 1], xs[i]]);
  return tratti;
}
export function intervalliLiberi(contorno: Punto[], ostacoli: Punto[][], y: number) {
  let liberi = intervalli(contorno, y);
  for (const o of ostacoli) {
    for (const [p, q] of intervalli(o, y)) {
      const nuovi: Intervallo[] = [];
      for (const [a, b] of liberi) {
        if (a < p) nuovi.push([a, Math.min(b, p)]);
        if (b > q) nuovi.push([Math.max(a, q), b]);
      }
      liberi = nuovi;
    }
  }
  return liberi;
}
/** Integrazione delle sezioni libere. Gli intervalli sovrapposti sono sottratti una volta sola. */
export function areaFissiMq(contorno: Punto[], ostacoli: Punto[][]) {
  if (!ostacoli.length) return 0;
  const ys = contorno.map((p) => p.y), ymin = Math.min(...ys), ymax = Math.max(...ys);
  const livelli = [...new Set([...ys, ...ostacoli.flat().map((p) => p.y).filter((y) => y > ymin && y < ymax)])].sort((
    a,
    b,
  ) => a - b);
  let areaLibera = 0;
  for (let i = 1; i < livelli.length; i++) {
    const altezza = livelli[i] - livelli[i - 1];
    const passi = Math.max(1, Math.min(250, Math.ceil(altezza / 4)));
    for (let j = 0; j < passi; j++) {
      const y = livelli[i - 1] + (j + .5) * altezza / passi;
      areaLibera += intervalliLiberi(contorno, ostacoli, y).reduce((sum, [a, b]) => sum + b - a, 0) * altezza / passi;
    }
  }
  return Math.max(0, areaPoligono(contorno) - areaLibera) / 10000;
}
