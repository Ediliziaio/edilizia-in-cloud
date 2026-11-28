import type { Punto } from "./modello.ts";

/** Profilo visto dall'alto. I quattro giunti hanno tangenti coincidenti e
 * toccano i quattro lati dell'ingombro. Le unità sono quelle del chiamante. */
export function contornoTavolinoOrganico(larghezza: number, profondita: number): Punto[] {
  const curve = [
    [-.50, .12, -.50, -.17, -.23, -.50, .12, -.50],
    [.12, -.50, .37, -.50, .50, -.34, .50, -.12],
    [.50, -.12, .50, .22, .17, .50, -.10, .50],
    [-.10, .50, -.37, .50, -.50, .39, -.50, .12],
  ];
  return curve.flatMap(([x0, y0, x1, y1, x2, y2, x3, y3]) =>
    Array.from({ length: 12 }, (_, i) => {
      const t = i / 12, u = 1 - t;
      const cubica = (a: number, b: number, c: number, d: number) => u ** 3 * a + 3 * u * u * t * b + 3 * u * t * t * c + t ** 3 * d;
      return { x: larghezza * cubica(x0, x1, x2, x3), y: profondita * cubica(y0, y1, y2, y3) };
    }));
}

/** Superellisse del rivestimento, identica in pianta, nel PDF e nel modello 3D. */
export function contornoPouf(larghezza: number, profondita: number, rettangolare: boolean): Punto[] {
  const potenza = (v: number) => Math.abs(v) < 1e-12 ? 0 : Math.sign(v) * Math.abs(v) ** (rettangolare ? .38 : 1);
  return Array.from({ length: 64 }, (_, i) => {
    const angolo = i * 2 * Math.PI / 64;
    return { x: larghezza * .5 * potenza(Math.cos(angolo)), y: profondita * .5 * potenza(Math.sin(angolo)) };
  });
}

/** Assi della base e della calotta, sul lato lungo della piantana. */
export function quotePiantanaArco(larghezza: number, profondita: number) {
  const rBase = Math.min(profondita * .5, larghezza * .17);
  const rCalotta = Math.min(profondita * .48, larghezza * .19);
  return { rBase, rCalotta, xBase: -larghezza / 2 + rBase, xCalotta: larghezza / 2 - rCalotta };
}
