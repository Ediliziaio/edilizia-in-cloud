import { ARREDI_KENNEY } from "../../../../shared/planimetrie/arrediKenney";
import proiezioni from "./proiezioniKenney.json";
import type { Forma } from "./simboli";

const tipi = new Map<string, string>(ARREDI_KENNEY.map(m => [m.id, m.tipo]));

// Poligoni visibili dall'alto, normalizzati in millesimi dell'ingombro di ciascun GLB.
const sagome = proiezioni as unknown as Record<string, [string, number[]][]>;

export function formeKenney(tipo: string, id: string | undefined, larghezza: number, profondita: number): Forma[] | undefined {
  if (!id || tipi.get(id) !== tipo) return;
  return sagome[id].map(([colore, coordinate]) => {
    const punti = [];
    for (let i = 0; i < coordinate.length; i += 2) {
      punti.push({ x: coordinate[i] * larghezza / 1000, y: coordinate[i + 1] * profondita / 1000 });
    }
    return { punti, chiuso: true, sottile: true, riempimento: "#" + colore };
  });
}
