import { distanzaDalContorno, puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import type { FormatoCasa, ScenaCasa } from "./regiaCasa";
import type { PianoPer3D, Telecamera3D, V3 } from "./tred";
import { aperturaPercorribile, muroPresente } from "./tred/scena";
import { passoLibero, localeAllaPosizione } from "./tred/telecamera";

export const qualitaCinema = {
  rapida: [640, 360, 12],
  hd: [1280, 720, 24],
  full: [1920, 1080, 30],
  fluida: [1920, 1080, 60],
  uhd: [3840, 2160, 30],
} as const;
export type QualitaCinema = keyof typeof qualitaCinema;
export type Taglio = FormatoCasa | "1:1";
export type Programma = "visita" | "immobiliare" | "social" | "cliente" | "confronto";
export interface Cinema {
  qualita: QualitaCinema;
  programma: Programma;
  piani: PianoPer3D[];
  esterno: boolean;
  cammina?: boolean;
  urbano?: boolean;
  tramonto: boolean;
  importo?: number;
  decora?: boolean;
  marchio?: string;
  mp4?: boolean;
  live?: {
    riferimentoAI?: boolean;
    indice: number;
    avvia: (frame: (t: number) => HTMLCanvasElement) => Promise<void>;
  };
}
export type RipresaCasa = ScenaCasa & { fase?: "fatto" | "progetto"; esterno?: boolean };

export function dimensioniCinema(q: QualitaCinema, formato: Taglio) {
  const [l, h, fps] = qualitaCinema[q];
  return { larghezza: formato === "16:9" ? l : h, altezza: formato === "9:16" ? l : h, fps };
}

export function sequenzaCinema(scene: ScenaCasa[], op: Cinema): RipresaCasa[] {
  if (!scene.length) throw Error("Scegli una stanza per iniziare.");
  if (op.programma === "confronto") {
    return scene.flatMap((s): RipresaCasa[] => {
      const prima = op.piani.find((p) => p.id === s.piano)?.piante.fatto;
      if (!prima?.locali.some((l) => l.id === s.locale))
        throw Error(
          "Per il confronto scegli locali presenti con lo stesso identificativo in entrambe le versioni.",
        );
      return [
        { ...s, nome: "Prima · " + s.nome, pianta: prima, fase: "fatto" as const, arredoId: undefined },
        { ...s, nome: "Dopo · " + s.nome, fase: "progetto" as const, arredoId: undefined },
      ];
    });
  }
  return op.esterno ? [{ ...scene[0], esterno: true, nome: "Esterno" }, ...scene] : scene;
}

function occupato(s: ScenaCasa, p: { x: number; y: number }) {
  return s.pianta.elementi.some((e) => {
    if (["tappeto", "quadro", "tenda"].includes(e.tipo)) return false;
    const r = (e.rotazione * Math.PI) / 180,
      x = p.x - e.centro.x,
      y = p.y - e.centro.y;
    return (
      Math.abs(x * Math.cos(r) + y * Math.sin(r)) < (e.larghezza ?? 100) / 2 + 14 &&
      Math.abs(y * Math.cos(r) - x * Math.sin(r)) < (e.profondita ?? 100) / 2 + 14
    );
  });
}

// Movimento breve nella zona libera della stanza. La camera si ferma prima dei mobili.
export function carrello(s: ScenaCasa, vista: "fatto" | "progetto", camera: Telecamera3D) {
  const a = camera.posizione;
  const dx = camera.guarda[0] - a[0],
    dz = camera.guarda[2] - a[2];
  const d = Math.hypot(dx, dz);
  const contorno = s.pianta.locali.find((l) => l.id === s.locale)?.contorno;
  const spostamento: V3 = [0, 0, 0];
  if (!contorno || s.tratto || !d) return spostamento;
  for (let passo = 0.04; passo <= Math.min(0.68, d * 0.24); passo += 0.04) {
    const b: V3 = [a[0] + (dx * passo) / d, a[1], a[2] + (dz * passo) / d];
    const p = { x: b[0] * 100, y: b[2] * 100 };
    if (
      !puntoNelPoligono(p, contorno) ||
      distanzaDalContorno(p, contorno) < 14 ||
      !passoLibero(s.pianta, vista, a, b)
    )
      break;
    if (occupato(s, p)) break;
    spostamento[0] = b[0] - a[0];
    spostamento[2] = b[2] - a[2];
  }
  return spostamento;
}

/** Ingresso da un'apertura reale fra locali adiacenti. Se il breve tratto non è libero
 * si lascia alla regia la panoramica interna, senza interpolare attraverso le pareti. */
export function ingressoCinema(
  da: RipresaCasa | undefined,
  a: RipresaCasa,
  vista: "fatto" | "progetto",
  formato: Taglio,
) {
  if (!da || da.esterno || da.piano !== a.piano || da.locale === a.locale || a.tratto || a.arredoId) return;
  const pianta = a.pianta;
  for (const v of pianta.aperture) {
    if (
      (v.tipo !== "varco" && v.tipo !== "porta") ||
      !aperturaPercorribile(v, vista) ||
      v.larghezza < 75 ||
      v.davanzale > 3
    )
      continue;
    const muro = pianta.muri.find((m) => m.id === v.muroId && muroPresente(m.stato, vista));
    if (!muro) continue;
    const dx = muro.b.x - muro.a.x,
      dz = muro.b.y - muro.a.y,
      l = Math.hypot(dx, dz);
    if (!l || v.posizione < v.larghezza / 2 || v.posizione + v.larghezza / 2 > l) continue;
    const x = (muro.a.x + (dx * v.posizione) / l) / 100,
      z = (muro.a.y + (dz * v.posizione) / l) / 100;
    for (const segno of [-1, 1]) {
      const nx = (-dz * segno) / l,
        nz = (dx * segno) / l;
      const punto = (d: number): V3 => [x + nx * d, 1.49, z + nz * d];
      const daMetri = -0.78 - muro.spessore / 200;
      // Riduci solo la corsa dopo la soglia se un mobile limita lo spazio di arrivo.
      // L’avvicinamento deve restare sempre percorribile per intero.
      for (const arrivo of [0.85, 0.62, 0.46, 0.34]) {
        const aMetri = arrivo + muro.spessore / 200;
        if (
          localeAllaPosizione(pianta, punto(daMetri)) !== da.locale ||
          localeAllaPosizione(pianta, punto(aMetri)) !== a.locale
        )
          continue;
        let libero = true;
        for (let i = 0; i <= 36; i++) {
          const p = punto(daMetri + ((aMetri - daMetri) * i) / 36);
          if (
            !passoLibero(pianta, vista, punto(daMetri), p, true) ||
            occupato(a, { x: p[0] * 100, y: p[2] * 100 })
          ) {
            libero = false;
            break;
          }
        }
        if (!libero) continue;
        return {
          porta: v.id,
          delta: [nx * (aMetri - daMetri), 0, nz * (aMetri - daMetri)] as V3,
          camera: {
            posizione: punto(daMetri),
            guarda: [x + nx * 4, 1.19, z + nz * 4],
            fov: formato === "9:16" ? 82 : 68,
          } as Telecamera3D,
        };
      }
    }
  }
}
