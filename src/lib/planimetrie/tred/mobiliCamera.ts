import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

type Centro = { x: number; z: number };
type Materiale = (nome: string) => CostruttoreMesh;

export function costruisciComodino(centro: Centro, r: number, l: number, p: number, h: number, modello: string, materiale: Materiale) {
  if (Math.min(l, p, h) <= 0) return;
  const c = Math.cos(r), s = Math.sin(r);
  const punto = (x: number, y: number, z: number): V3 => [centro.x + x * c - z * s, y, centro.z + x * s + z * c];
  if (modello === "tondo_travertino") {
    const anello = (scala: number, y: number, scanalato = false) => Array.from({ length: 96 }, (_, i) => {
      const a = 2 * Math.PI * i / 96;
      const f = scala * (scanalato ? 1 - .032 * (1 - Math.cos(24 * a)) : 1);
      return punto(l * .5 * f * Math.cos(a), y, p * .5 * f * Math.sin(a));
    });
    materiale("rovere_chiaro").anelliOrizzontali([
      anello(.61, 0), anello(.66, h * .025, true), anello(.66, h * .93, true),
    ]);
    materiale("piano_travertino").anelliOrizzontali([
      anello(.96, h * .925), anello(1, h * .94), anello(1, h * .983), anello(.97, h),
    ]);
    return;
  }

  const rovere = materiale("rovere_chiaro"), ottone = materiale("ottone");
  const piano = .63 * h;
  const bordo = Math.min(.017, p * .035, l * .035, piano * .04);
  rovere.scatola(centro.x, centro.z, piano * .27, l, p * .97, piano * .73, r, 0, -.015 * p, 0, bordo);
  rovere.scatola(centro.x, centro.z, piano * .32, l * .94, p * .04, piano * .59, r, 0, p * .475, 0, bordo * .5);
  ottone.scatola(centro.x, centro.z, piano * .76, l * .29, p * .014, piano * .023, r, 0, p * .493, 0, bordo * .2);
  for (const x of [-.385, .385]) for (const z of [-.36, .36]) {
    rovere.tubo([punto(x * l, piano * .27, z * p), punto(x * l, 0, z * p)],
      Math.min(l, p) * .037, 12);
  }
  const x = -.18 * l, z = -.12 * p;
  const rad = Math.min(l * .22, p * .22, (h - piano) * .44);
  ottone.tubo([punto(x, piano, z), punto(x, piano + (h - piano) * .035, z)], rad * .64, 32);
  ottone.tubo([punto(x, piano, z), punto(x, h - rad * 1.85, z)], rad * .14, 16);
  const [cx, cy, cz] = punto(x, h - rad, z);
  materiale("vetro_opalino").sfera(cx, cy, cz, rad, 16);
}

export function costruisciCassettiera(centro: Centro, r: number, l: number, p: number, h: number, alta: boolean, materiale: Materiale) {
  if (Math.min(l, p, h) <= 0) return;
  const c = Math.cos(r), s = Math.sin(r);
  const punto = (x: number, y: number, z: number): V3 => [centro.x + x * c - z * s, y, centro.z + x * s + z * c];
  const rovere = materiale("rovere_chiaro"), ombra = materiale("grafite");
  const smusso = Math.min(.018, l * .025, p * .03, h * .02);
  const zoccolo = Math.min(h * .09, .065), top = Math.min(h * .045, .025);
  ombra.scatola(centro.x, centro.z, 0, l * .89, p * .84, zoccolo, r, 0, 0, 0, smusso * .4);
  rovere.scatola(centro.x, centro.z, zoccolo, l * .99, p * .94, h - top - zoccolo, r, 0, -.028 * p, 0, smusso);
  const fronte = p * (alta ? .470 : .473), fondo = zoccolo + h * .015, cima = h - top - h * .014;
  const passo = (cima - fondo) / (alta ? 7 : 3);
  const fuga = Math.min(.005, passo * .06);
  for (let i = 0; i < (alta ? 7 : 3); i++) {
    const y = fondo + i * passo;
    rovere.scatola(centro.x, centro.z, y, l * .966, p * .045, passo - fuga, r, 0, fronte, 0, smusso * .42);
    if (alta) {
      const doghe = Math.min(48, Math.max(8, Math.round(l / .029)));
      const distanza = l * .92 / doghe, raggio = Math.min(p * .007, distanza * .2);
      for (let j = 0; j < doghe; j++) {
        const x = (j - (doghe - 1) / 2) * distanza, z = fronte + p * .022;
        rovere.tubo([punto(x, y + 2 * fuga, z), punto(x, y + passo - 2 * fuga, z)], raggio, 6);
      }
    } else {
      // Maniglia a gola in ottone posata a filo del frontale.
      materiale("ottone").scatola(centro.x, centro.z, y + passo * .81, l * .27, p * .008, passo * .038, r,
        0, p * .496, 0, fuga * .4);
    }
  }
  const pietra = alta ? materiale("piano_travertino") : rovere;
  pietra.scatola(centro.x, centro.z, h - top, l, p, top, r, 0, 0, 0, Math.min(smusso, top * .45));
}
