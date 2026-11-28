import { rettangoliIngombroArredo } from "../../../../shared/planimetrie/modelliArredo";
import { partiCucinaBagno, puntiAnello } from "../../../../shared/planimetrie/partiCucinaBagno";
import type { Composizione } from "../../../../shared/planimetrie/composizioniCucinaBagno";
import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

export function costruisciComposizione(c: Composizione, centro: { x: number; z: number }, r: number,
  l: number, p: number, h: number, costruttore: (materiale: string) => CostruttoreMesh) {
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
  for (const parte of partiCucinaBagno(c, l, p, h)) {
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
