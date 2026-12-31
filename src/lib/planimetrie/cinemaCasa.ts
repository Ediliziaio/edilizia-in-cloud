import { distanzaDalContorno, puntoNelPoligono } from "../../../shared/planimetrie/geometria";
import type { FormatoCasa, ScenaCasa } from "./regiaCasa";
import type { PianoPer3D, Telecamera3D, V3 } from "./tred";
import { passoLibero } from "./tred/telecamera";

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
  tramonto: boolean;
  importo?: number;
  decora?: boolean;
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
    if (
      s.pianta.elementi.some((e) => {
        if (["tappeto", "quadro", "tenda"].includes(e.tipo)) return false;
        const r = (e.rotazione * Math.PI) / 180,
          x = p.x - e.centro.x,
          y = p.y - e.centro.y;
        return (
          Math.abs(x * Math.cos(r) + y * Math.sin(r)) < (e.larghezza ?? 100) / 2 + 14 &&
          Math.abs(y * Math.cos(r) - x * Math.sin(r)) < (e.profondita ?? 100) / 2 + 14
        );
      })
    )
      break;
    spostamento[0] = b[0] - a[0];
    spostamento[2] = b[2] - a[2];
  }
  return spostamento;
}
