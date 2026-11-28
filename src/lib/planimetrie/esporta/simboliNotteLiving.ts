import { partiNotteLiving, type FinituraInterni } from "../../../../shared/planimetrie/collezioneNotteLiving";
import { ellisse, rettangoloArrotondato } from "./geometria";
import type { Forma } from "./simboli";

const COLORI: Record<FinituraInterni, string> = {
  rovere_chiaro: "#c6a781", legno: "#9c744e", lino_avorio: "#ddd0b5", tessuto: "#d4c4af", lenzuola: "#eef0f2",
  copriletto: "#a6ad9c", tessuto_divano: "#65776d", tessuto_cuscino: "#829180", grafite: "#414348",
  ottone: "#b39767", piano_travertino: "#d9c5aa", libro_ruggine: "#904f3d", libro_verde: "#65775f",
};

export function formeNotteLiving(tipo: string, modello: string, larghezza: number, profondita: number, altezza: number): Forma[] {
  if (Math.min(larghezza, profondita, altezza) <= 0) return [];
  return partiNotteLiving(tipo, modello, larghezza, profondita, altezza).filter(a => a.pianta)
    .sort((a, b) => a.y + a.h - b.y - b.h)
    .map(a => ({
      punti: a.forma === "ovale" ? ellisse({ x: a.x, y: a.z }, a.l / 2, a.p / 2, 32)
        : rettangoloArrotondato(a.x - a.l / 2, a.z - a.p / 2, a.x + a.l / 2, a.z + a.p / 2, Math.min(a.l, a.p) * (a.forma === "imbottito" ? .15 : .015)),
      chiuso: true, riempimento: COLORI[a.materiale],
    }));
}
