import { partiNotteLiving } from "../../../../shared/planimetrie/collezioneNotteLiving";
import { cuscinoImbottito } from "./divanoLino";
import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

export function costruisciNotteLiving(tipo: string, modello: string, centro: { x: number; z: number }, rotazione: number,
  l: number, p: number, h: number, materiale: (nome: string) => CostruttoreMesh) {
  if (Math.min(l, p, h) <= 0) return;
  const cos = Math.cos(rotazione), sin = Math.sin(rotazione);
  const mondo = (x: number, y: number, z: number): V3 => [centro.x + x * cos - z * sin, y, centro.z + x * sin + z * cos];
  for (const a of partiNotteLiving(tipo, modello, l * 100, p * 100, h * 100)) {
    const x = a.x / 100, z = a.z / 100, y = a.y / 100, larg = a.l / 100, prof = a.p / 100, alt = a.h / 100;
    const mesh = materiale(a.materiale);
    if (a.forma === "imbottito") {
      cuscinoImbottito(mesh, mondo(x, y + alt / 2, z), rotazione, [larg, alt, prof]);
    } else if (a.forma === "ovale") {
      const sezione = (quota: number, scala: number) => Array.from({ length: 32 }, (_, i) => {
        const angolo = i * Math.PI / 16;
        return mondo(x + larg * .5 * scala * Math.cos(angolo), quota, z + prof * .5 * scala * Math.sin(angolo));
      });
      const smusso = Math.min(.015, alt * .14, larg * .02, prof * .02);
      mesh.anelliOrizzontali([sezione(y, .976), sezione(y + smusso, 1), sezione(y + alt - smusso, 1), sezione(y + alt, .976)]);
    } else {
      mesh.scatola(centro.x, centro.z, y, larg, prof, alt, rotazione, x, z, 0, Math.min(.008, alt * .12, larg * .04, prof * .04));
    }
  }
}
