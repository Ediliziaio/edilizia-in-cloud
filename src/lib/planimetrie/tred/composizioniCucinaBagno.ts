import { rettangoliIngombroArredo } from "../../../../shared/planimetrie/modelliArredo";
import { partiCucinaBagno, puntiAnello } from "../../../../shared/planimetrie/partiCucinaBagno";
import type { ParteComposizione } from "../../../../shared/planimetrie/partiCucinaBagno";
import type { Composizione } from "../../../../shared/planimetrie/composizioniCucinaBagno";
import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

export function costruisciComposizione(c: Composizione, centro: { x: number; z: number }, r: number,
  l: number, p: number, h: number, costruttore: (materiale: string) => CostruttoreMesh) {
  if (Math.min(l, p, h) <= 0) return;
  const cos = Math.cos(r), sin = Math.sin(r);
  if (c.tipo === "cucina_angolare") {
    const [principale, ritorno] = rettangoliIngombroArredo(c.tipo, l * 100, p * 100);
    const sposta = (q: typeof principale) => ({
      x: centro.x + (q.x * cos - q.y * sin) / 100,
      z: centro.z + (q.x * sin + q.y * cos) / 100,
    });
    costruisciComposizione(c.principale, sposta(principale), r, principale.larghezza / 100, principale.profondita / 100, h, costruttore);
    if (ritorno) costruisciComposizione(c.ritorno, sposta(ritorno), r - Math.PI / 2, ritorno.profondita / 100, ritorno.larghezza / 100, h, costruttore);
    return;
  }
  // Le quote restano quelle condivise con il simbolo tecnico; il frontale viene
  // fresato qui perché l'incavo deve esistere anche nell'esportazione delle mesh.
  const prof = c.tipo === "lavabo" ? p : p * (c.tipo !== "vasca" && c.snack ? .68 : .98);
  const fronte = c.tipo === "lavabo" ? p * .463 : (c.tipo !== "vasca" && c.snack ? p * .15 : 0) + prof / 2 - prof * .021;
  const spessoreFronte = c.tipo === "lavabo" ? p * .042 : prof * .036;
  const uguale = (a: number, b: number) => Math.abs(a - b) < 1e-8;
  const eFrontale = (a: ParteComposizione) => c.tipo !== "vasca" && a.materiale === c.ante
    && uguale(a.z, fronte) && uguale(a.p, spessoreFronte);
  const eManiglia = (a: ParteComposizione) => c.tipo === "lavabo"
    ? a.materiale === "grafite" && uguale(a.z, fronte + p * .021) && uguale(a.p, p * .018)
    : c.tipo !== "vasca" && a.materiale === "inox" && uguale(a.p, prof * .008) && uguale(a.h, h * .011);
  for (const parte of partiCucinaBagno(c, l, p, h)) {
    if (eManiglia(parte)) continue;
    if (eFrontale(parte)) {
      costruisciFrontaleGola(parte, centro, r, costruttore);
      continue;
    }
    const mesh = costruttore(parte.materiale);
    if (parte.anelli) {
      mesh.anelliOrizzontali(parte.anelli.map(a => puntiAnello(parte.x, parte.z, a).map(({ x, y }): V3 =>
        [centro.x + x * cos - y * sin, a.y, centro.z + x * sin + y * cos])));
    } else {
      mesh.scatola(centro.x, centro.z, parte.y, parte.l, parte.p, parte.h, r, parte.x, parte.z, 0,
        Math.min(.004, parte.l * .04, parte.p * .04, parte.h * .14));
    }
  }
}

/** Presa ricavata nel bordo del pannello: due spalle, fondo e dorso arretrato. */
function costruisciFrontaleGola(a: ParteComposizione, centro: { x: number; z: number }, r: number,
  materiale: (nome: string) => CostruttoreMesh) {
  const legno = materiale(a.materiale), ombra = materiale("grafite");
  const gola = Math.min(.022, a.h * .12), spalla = Math.min(.025, a.l * .06);
  const smusso = Math.min(.0018, a.p * .15, gola * .12);
  const blocco = (mesh: CostruttoreMesh, x: number, z: number, y: number, l: number, p: number, h: number) =>
    mesh.scatola(centro.x, centro.z, y, l, p, h, r, x, z, 0, smusso);
  blocco(legno, a.x, a.z, a.y, a.l, a.p, a.h - gola);
  for (const lato of [-1, 1]) blocco(legno, a.x + lato * (a.l - spalla) / 2, a.z,
    a.y + a.h - gola, spalla, a.p, gola);
  // Il fondo non è una linea dipinta: è arretrato di oltre metà dello spessore.
  blocco(ombra, a.x, a.z - a.p * .34, a.y + a.h - gola,
    a.l - 2 * spalla, a.p * .20, gola);
}
