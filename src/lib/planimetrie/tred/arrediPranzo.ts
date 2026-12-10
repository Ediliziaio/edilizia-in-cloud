import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

type Centro = { x: number; z: number };
type Materiale = (nome: string) => CostruttoreMesh;
type Posa = (x: number, y: number, z: number) => V3;

function posa(centro: Centro, rotazione: number): Posa {
  const c = Math.cos(rotazione), s = Math.sin(rotazione);
  return (x, y, z) => [centro.x + x * c - z * s, y, centro.z + x * s + z * c];
}

function ellisse(mondo: Posa, x: number, y: number, z: number, rx: number, rz: number, n = 48): V3[] {
  return Array.from({ length: n }, (_, i) => {
    const a = i * Math.PI * 2 / n;
    return mondo(x + rx * Math.cos(a), y, z + rz * Math.sin(a));
  });
}

export function costruisciTavoloOvale(centro: Centro, rotazione: number, l: number, p: number, h: number, materiale: Materiale) {
  const mondo = posa(centro, rotazione), rovere = materiale("rovere_chiaro");
  const spesso = Math.min(.044, h * .07, l * .07, p * .07);
  const piano = (y: number, bordo: number) => ellisse(mondo, 0, y, 0, l / 2 - bordo, p / 2 - bordo);
  rovere.anelliOrizzontali([
    piano(h - spesso, spesso * .61), piano(h - spesso * .40, spesso * .10),
    piano(h - spesso * .27, 0), piano(h - spesso * .11, 0), piano(h, spesso * .11),
  ]);
  for (const x of [-.23 * l, .23 * l]) {
    const sezione = (y: number, k: number) => ellisse(mondo, x, y, 0, l * .105 * k, p * .18 * k);
    const zoccolo = h * .024;
    materiale("grafite").anelliOrizzontali([sezione(0, .86), sezione(zoccolo, .86)]);
    rovere.anelliOrizzontali([sezione(zoccolo, .96), sezione(zoccolo + spesso * .13, 1),
      sezione(h * .83, .78), sezione(h - spesso, .81)]);
  }
}

const differenza = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function normale(a: V3, b: V3): V3 {
  const x = a[1] * b[2] - a[2] * b[1], y = a[2] * b[0] - a[0] * b[2], z = a[0] * b[1] - a[1] * b[0];
  const n = Math.hypot(x, y, z) || 1;
  return [x / n, y / n, z / n];
}

/** Curve trasversali dal labbro anteriore al bordo superiore dello schienale.
 * z e y al centro, semilarghezza, variazioni di z e y sulle due ali. */
const SEZIONI_GUSCIO = [
  [.5, .527, .37, -.046, .018], [.425, .54, .453, -.05, .026],
  [.215, .528, .5, -.025, .055], [-.045, .507, .493, .025, .100],
  [-.203, .505, .465, .060, .138], [-.270, .517, .452, .085, .145],
  [-.305, .548, .447, .099, .150], [-.330, .602, .445, .113, .146],
  [-.358, .695, .446, .139, .118], [-.398, .810, .445, .155, .065],
  [-.455, .946, .430, .154, -.026], [-.478, 1, .385, .129, -.037],
];

export function costruisciSediaGuscio(centro: Centro, rotazione: number, l: number, p: number, h: number, materiale: Materiale) {
  const mondo = posa(centro, rotazione), stoffa = materiale("tessuto"), legno = materiale("rovere_chiaro");
  const metallo = materiale("grafite"), passi = 18;
  // La seduta e lo schienale sono la stessa superficie. Il lato esterno in legno
  // scende sotto la seduta e arretra progressivamente dietro lo schienale.
  const superficie = (esterno: boolean) => SEZIONI_GUSCIO.map(([z, y, w, alaZ, alaY], i) => {
    const frazioneSchienale = Math.max(0, Math.min(1, (i - 4) / 4));
    return Array.from({ length: passi + 1 }, (_, k) => {
      const u = k * 2 / passi - 1, ala = u * u;
      const spessoreY = esterno ? (1 - frazioneSchienale) * Math.min(h * .026, .018) : 0;
      const spessoreZ = esterno ? frazioneSchienale * p * .022 : 0;
      return mondo(l * w * u, h * (y + alaY * ala) - spessoreY, p * (z + alaZ * ala) - spessoreZ);
    });
  });
  const interno = superficie(false), esterno = superficie(true);
  for (const [griglia, mesh, verso] of [[interno, stoffa, 1], [esterno, legno, -1]] as const) {
    const normali = griglia.map((fila, i) => fila.map((_, k) => {
      const larghezza = differenza(fila[Math.min(k + 1, passi)], fila[Math.max(k - 1, 0)]);
      const arco = differenza(griglia[Math.min(i + 1, griglia.length - 1)][k], griglia[Math.max(i - 1, 0)][k]);
      const [nx, ny, nz] = normale(larghezza, arco);
      return [nx * verso, ny * verso, nz * verso] as V3;
    }));
    for (let i = 1; i < griglia.length; ++i) for (let k = 1; k <= passi; ++k) {
      mesh.quadLiscio([griglia[i-1][k-1], griglia[i-1][k], griglia[i][k], griglia[i][k-1]],
        [normali[i-1][k-1], normali[i-1][k], normali[i][k], normali[i][k-1]]);
    }
  }
  const ultima = interno.length - 1;
  function bordo(i: number, k: number, j: number, m: number) {
    const a = interno[i][k], b = interno[j][m], c = esterno[j][m], d = esterno[i][k];
    legno.quad(a, b, c, d, normale(differenza(d, a), differenza(b, a)));
  }
  for (let k = 1; k <= passi; k++) {
    bordo(0, k - 1, 0, k);
    bordo(ultima, k, ultima, k - 1);
  }
  for (let i = 1; i <= ultima; i++) {
    bordo(i - 1, passi, i, passi);
    bordo(i, 0, i - 1, 0);
  }
  const r = Math.min(.013, l * .027, p * .027);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const piede = (y: number, k: number) => ellisse(mondo, x * l * .402, y, z * p * .407, r * k, r * k, 12);
    const attacco = ellisse(mondo, x * l * .26, h * .524, z * p * .211, r, r, 12);
    const quota = h * .014;
    materiale("guarnizione").anelliOrizzontali([piede(0, .69), piede(quota, .73)]);
    metallo.anelliOrizzontali([piede(quota, .73), attacco]);
  }
}
