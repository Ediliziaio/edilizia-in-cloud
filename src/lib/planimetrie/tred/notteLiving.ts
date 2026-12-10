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
    if (tipo.startsWith("letto") && a.materiale === "copriletto") {
      costruisciCoperta(mesh, mondo, rotazione, x, z, y, larg, prof, alt);
    } else if (a.forma === "imbottito") {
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

/** Piumino con falde sui fianchi e al piede; la biancheria resta una mesh chiusa. */
function costruisciCoperta(mesh: CostruttoreMesh, mondo: (x: number, y: number, z: number) => V3,
  r: number, x: number, z: number, y: number, l: number, p: number, h: number) {
  const spessore = Math.min(.004, h * .10);
  // Campionamento concentrato sul bordo: la falda gira oltre il materasso,
  // senza attraversarne la superficie con un'interpolazione troppo larga.
  const us = [-1, -.99, -.98, -.975, ...Array.from({ length: 23 }, (_, i) => (i - 11) / 12), .975, .98, .99, 1];
  const vs = [...Array.from({ length: 18 }, (_, i) => -1 + i / 9), .975, .98, .99, 1];
  const caduta = Math.min(.14, l * .09, p * .13, y * .28);
  const quota = (u: number, v: number) => {
    const bordo = Math.max(0, (Math.abs(u) - .975) / .025);
    const piede = Math.max(0, (v - .975) / .025);
    const falda = Math.max(caduta * Math.sin(bordo * Math.PI / 2), caduta * .61 * Math.sin(piede * Math.PI / 2));
    // Pieghe larghe e poco profonde, più visibili nelle falde libere.
    const piega = h * .065 * Math.sin(v * 13 + u * 2) * Math.abs(u) ** 6
      + h * .035 * Math.sin(u * 11 + v * 3) * ((v + 1) / 2) ** 3;
    return y + h * (.83 + .09 * (1 - u ** 4) * (1 - v ** 4)) - falda + piega;
  };
  const punto = (u: number, v: number, sotto = false) => mondo(x + u * l / 2, quota(u, v) - (sotto ? spessore : 0), z + v * p / 2);
  const normale = (u: number, v: number, sotto = false): V3 => {
    const eps = .0001;
    const du = (quota(Math.min(1, u + eps), v) - quota(Math.max(-1, u - eps), v))
      / ((Math.min(1, u + eps) - Math.max(-1, u - eps)) * l / 2);
    const dv = (quota(u, Math.min(1, v + eps)) - quota(u, Math.max(-1, v - eps)))
      / ((Math.min(1, v + eps) - Math.max(-1, v - eps)) * p / 2);
    const mag = Math.hypot(du, 1, dv), segno = sotto ? -1 : 1;
    return [(-du * Math.cos(r) + dv * Math.sin(r)) / mag * segno, segno / mag,
      (-du * Math.sin(r) - dv * Math.cos(r)) / mag * segno];
  };
  for (const sotto of [false, true]) for (let i = 0; i < us.length - 1; i++) for (let j = 0; j < vs.length - 1; j++) {
    const [u, u2] = [us[i], us[i + 1]], [v, v2] = [vs[j], vs[j + 1]];
    mesh.quadLiscio([punto(u, v, sotto), punto(u2, v, sotto), punto(u2, v2, sotto), punto(u, v2, sotto)],
      [normale(u, v, sotto), normale(u2, v, sotto), normale(u2, v2, sotto), normale(u, v2, sotto)]);
  }
  for (const lato of [-1, 1]) {
    for (let i = 0; i < us.length - 1; i++) {
      const [a, b] = [us[i], us[i + 1]];
      mesh.quad(punto(a, lato), punto(b, lato), punto(b, lato, true), punto(a, lato, true), [-lato * Math.sin(r), 0, lato * Math.cos(r)]);
    }
    for (let j = 0; j < vs.length - 1; j++) {
      const [a, b] = [vs[j], vs[j + 1]];
      mesh.quad(punto(lato, a), punto(lato, b), punto(lato, b, true), punto(lato, a, true), [lato * Math.cos(r), 0, lato * Math.sin(r)]);
    }
  }
}
