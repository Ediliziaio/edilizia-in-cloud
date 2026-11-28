import type { BloccoCadLibero, SegnoCad } from "../../../../shared/planimetrie/blocchiCadLiberi";
import { ellisse, rettangoloArrotondato } from "./geometria";
import type { Forma } from "./simboli";

function formaOriginale(segno: SegnoCad): Forma {
  switch (segno[0]) {
    case "line": {
      const [, x1, y1, x2, y2, spessore] = segno;
      return { punti: [{ x: x1, y: y1 }, { x: x2, y: y2 }], chiuso: false, sottile: spessore <= .8 };
    }
    case "rect": {
      const [, x, y, l, p, r, riempimento, spessore] = segno;
      return { punti: rettangoloArrotondato(x, y, x + l, y + p, r), chiuso: true, riempimento, sottile: spessore <= .8 };
    }
    case "circle": {
      const [, x, y, r, riempimento, spessore] = segno;
      return { punti: ellisse({ x, y }, r, r, 40), chiuso: true, riempimento, sottile: spessore <= .8 };
    }
  }
}

export function formeBloccoCad(blocco: BloccoCadLibero, larghezza: number, profondita: number): Forma[] {
  return blocco.segni.map(segno => {
    const forma = formaOriginale(segno);
    return { ...forma, colore: "#374151", punti: forma.punti.map(p => ({
      x: (p.x / blocco.polliciL - .5) * larghezza,
      y: (p.y / blocco.polliciP - .5) * profondita,
    })) };
  });
}
