import { quotePiantanaArco } from "../../../../shared/planimetrie/formeLiving";
import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

export function costruisciPiantana(
  variante: "arco_metallo" | "stelo_paralume", centro: { x: number; z: number }, rotazione: number,
  l: number, p: number, h: number, materiale: (id: string) => CostruttoreMesh,
) {
  if (Math.min(l, p, h) <= 0) return;
  const cos = Math.cos(rotazione), sin = Math.sin(rotazione);
  const punto = (x: number, y: number, z = 0): V3 => [centro.x + x * cos - z * sin, y, centro.z + x * sin + z * cos];
  const profilo = (id: string, x: number, quote: number[][], aperto = false, pieghe = false) => {
    const lati = pieghe ? 64 : 32;
    const anelli = quote.map(([y, r]) => Array.from({ length: lati }, (_, i) => {
      const a = i * 2 * Math.PI / lati, rad = pieghe && i % 2 ? r * .969 : r;
      return punto(x + rad * Math.cos(a), y, rad * Math.sin(a));
    }));
    materiale(id).anelliOrizzontali(anelli, !aperto);
  };
  if (variante === "arco_metallo") {
    const { xBase, rBase, xCalotta, rCalotta } = quotePiantanaArco(l, p);
    profilo("piano_travertino", xBase, [[0, rBase * .96], [h * .004, rBase], [h * .065, rBase], [h * .07, rBase * .96]]);
    const asta = Math.min(.012, rBase * .1, h * .01), fine = 2.04;
    const partenza = h * .48, salita = h - asta - partenza;
    const braccio = Array.from({ length: 33 }, (_, i) => {
      const a = fine * i / 32;
      return punto(xBase + (xCalotta - xBase) * (1 - Math.cos(a)) / (1 - Math.cos(fine)), partenza + salita * Math.sin(a));
    });
    materiale("metallo").tubo([punto(xBase, h * .068), ...braccio], asta);
    const cima = braccio[braccio.length - 1][1], discesa = Math.min(rCalotta * .89, h * .16);
    profilo("metallo", xCalotta, [[cima - h * .025, asta * 1.45], [cima, asta * 1.45]]);
    const vetta = cima - h * .02, bordo = vetta - discesa;
    profilo("laccato", xCalotta, [[bordo, rCalotta], [bordo + discesa * .23, rCalotta * .985],
      [bordo + discesa * .46, rCalotta * .90], [bordo + discesa * .68, rCalotta * .74],
      [bordo + discesa * .86, rCalotta * .53], [vetta, asta * 1.4]], true);
    profilo("luce_calda", xCalotta, [[bordo, rCalotta * .98], [bordo + discesa * .06, rCalotta * .98]]);
    return;
  }
  const r = Math.min(l, p) * .5;
  profilo("ottone", 0, [[0, r * .63], [h * .006, r * .70], [h * .017, r * .70], [h * .024, r * .61]]);
  profilo("rovere_chiaro", 0, [[h * .024, r * .135], [h * .049, r * .15], [h * .68, r * .067], [h * .79, r * .08]]);
  profilo("ottone", 0, [[h * .77, r * .083], [h * .82, r * .083]]);
  profilo("luce_calda", 0, [[h * .82, r * .065], [h * .834, r * .149], [h * .854, r * .16], [h * .866, r * .08]]);
  // Le stecche collegano il portalampada all'orlo superiore. Il foro lascia vedere il bulbo dall'alto.
  for (let i = 0; i < 3; i++) {
    const a = 2 * Math.PI * i / 3;
    materiale("ottone").tubo([punto(0, h * .80), punto(r * .64 * Math.cos(a), h * .995, r * .64 * Math.sin(a))], Math.min(.0024, r * .015));
  }
  profilo("tessuto", 0, [[h * .749, r], [h * .755, r], [h * .996, r * .65], [h, r * .645],
    [h, r * .628], [h * .75, r * .984], [h * .749, r]], true, true);
}
