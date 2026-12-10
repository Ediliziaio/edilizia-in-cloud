import { rettangoliIngombroArredo } from "../../../../shared/planimetrie/modelliArredo";
import { partiCucinaBagno, puntiAnello } from "../../../../shared/planimetrie/partiCucinaBagno";
import type { Composizione } from "../../../../shared/planimetrie/composizioniCucinaBagno";
import type { Forma } from "./simboli";

const colori: Record<string, string> = {
  piano_travertino: "#e7d6b9", quarzo: "#ddd8ce", ceramica: "#fbfaf7", ceramica_satinata: "#eeebe5",
  induzione: "#353a40", grafica_induzione: "#b3b5b6", inox: "#d5dbdd", rovere_chiaro: "#dac4a6", grafite: "#555a5b",
};
function rett(x: number, z: number, l: number, p: number, riempimento?: string): Forma {
  const x0 = x - l / 2, x1 = x + l / 2, y0 = z - p / 2, y1 = z + p / 2;
  return { punti: [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }], chiuso: true, riempimento };
}
export function formeComposizione(c: Composizione, l: number, p: number): Forma[] {
  if (c.tipo === "cucina_angolare") {
    const [principale, ritorno] = rettangoliIngombroArredo(c.tipo, l, p);
    const lungo = formeComposizione(c.principale, principale.larghezza, principale.profondita)
      .map(f => ({ ...f, punti: f.punti.map(q => ({ x: q.x + principale.x, y: q.y + principale.y })) }));
    if (!ritorno) return lungo;
    const corto = formeComposizione(c.ritorno, ritorno.profondita, ritorno.larghezza)
      .map(f => ({ ...f, punti: f.punti.map(q => ({ x: q.y + ritorno.x, y: -q.x + ritorno.y })) }));
    return [...lungo, ...corto];
  }
  const forme: Forma[] = [];
  if (c.tipo === "isola_cucina" || c.tipo === "cucina") {
    forme.push(rett(0, 0, l, p, colori[c.top]));
    const larghezza = l / c.moduli.length;
    for (const [i, modulo] of c.moduli.entries()) {
      const x = (i + .5 - c.moduli.length / 2) * larghezza;
      if (modulo === "dispensa") forme.push(rett(x, 0, larghezza, p, colori[c.ante]));
      if (modulo === "forno") forme.push(rett(x, p*.466, larghezza*.74, p*.026, colori.inox));
    }
  }
  for (const parte of partiCucinaBagno(c, l, p, 90)) {
    if (!parte.pianta) continue;
    const riempimento = colori[parte.materiale];
    if (!parte.anelli) {
      forme.push(rett(parte.x, parte.z, parte.l, parte.p, riempimento));
      continue;
    }
    if (parte.anelli.length === 2) {
      forme.push({ chiuso: true, punti: puntiAnello(parte.x, parte.z, parte.anelli[1]), riempimento });
      continue;
    }
    const [, bordo, , interno] = parte.anelli;
    forme.push({ chiuso: true, punti: puntiAnello(parte.x, parte.z, bordo), riempimento });
    forme.push({ chiuso: true, punti: puntiAnello(parte.x, parte.z, interno), riempimento: "#e7edef", sottile: true });
  }
  return forme;
}
