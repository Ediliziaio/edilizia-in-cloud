export type Punto = { x: number; y: number };
// Coordinate normalizzate in senso orario, a partire dall'angolo alto sinistro.
export type Angoli = [Punto, Punto, Punto, Punto];
export const intero: Angoli = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
export function valido(q: Angoli) {
  return q.every(({ x, y }, i) => {
    const b = q[(i + 1) % 4],
      c = q[(i + 2) % 4];
    return (
      x >= 0 &&
      y >= 0 &&
      x <= 1 &&
      y <= 1 &&
      (b.x - x) * (c.y - y) - (b.y - y) * (c.x - x) > 0.025
    );
  });
}

// Proposta conservativa: il contorno deve separare carta e fondo su tutti i lati.
export function trovaFoglio(
  data: Uint8ClampedArray,
  w: number,
  h: number,
): Angoli | null {
  if (Math.min(w, h) < 80 || data.length !== 4 * w * h) return null;
  const luce = (x: number, y: number) => {
    const i = 4 * (Math.round(y) * w + Math.round(x));
    return (data[i] + 2 * data[i + 1] + data[i + 2]) / 4;
  };
  const bordo: number[] = [],
    campione: number[] = [];
  for (let y = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2) {
      const l = luce(x, y);
      campione.push(l);
      if (x < 3 || y < 3 || x >= w - 3 || y >= h - 3) bordo.push(l);
    }
  const quantile = (a: number[], p: number) =>
    a.sort((a, b) => a - b)[Math.floor(a.length * p)];
  const fondo = quantile(bordo, 0.9),
    carta = quantile(campione, 0.85);
  if (carta < 145 || carta - fondo < 55) return null;
  const soglia = fondo + 0.45 * (carta - fondo);
  const q = intero.map((p) => ({ ...p })) as Angoli;
  const best = [Infinity, Infinity, Infinity, Infinity];
  let n = 0;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      if (
        luce(x, y) < soglia ||
        luce(x - 1, y) < soglia ||
        luce(x + 1, y) < soglia ||
        luce(x, y - 1) < soglia ||
        luce(x, y + 1) < soglia
      )
        continue;
      n++;
      const u = x / (w - 1),
        v = y / (h - 1),
        scores = [u + v, v - u, -u - v, u - v];
      for (let i = 0; i < 4; i++)
        if (scores[i] < best[i]) {
          best[i] = scores[i];
          q[i] = { x: u, y: v };
        }
    }
  if (!valido(q) || n < w * h * 0.22) return null;
  let area = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i],
      b = q[(i + 1) % 4],
      dx = b.x - a.x,
      dy = b.y - a.y,
      len = Math.hypot(dx, dy);
    area += (a.x * b.y - a.y * b.x) / 2;
    if (
      len < 0.32 ||
      Math.abs(i % 2 ? dx : dy) > 0.55 * len ||
      a.x < 0.035 ||
      a.y < 0.035 ||
      a.x > 0.965 ||
      a.y > 0.965
    )
      return null;
    let ok = 0;
    for (let j = 1; j < 25; j++) {
      const x = a.x + (dx * j) / 25,
        y = a.y + (dy * j) / 25;
      const sample = (d: number) =>
        luce((x - (d * dy) / len) * (w - 1), (y + (d * dx) / len) * (h - 1));
      if (
        Math.max(sample(0.012), sample(0.023)) > soglia &&
        sample(-0.023) < soglia
      )
        ok++;
    }
    if (ok < 20) return null;
  }
  if (area < 0.28 || area > 0.85 || n < 0.62 * w * h * area) return null;
  return q.map(({ x, y }) => ({
    x: x + (x < 0.5 ? -0.024 : 0.024),
    y: y + (y < 0.5 ? -0.024 : 0.024),
  })) as Angoli;
}

// Omografia inversa dal rettangolo di destinazione al quadrilatero sorgente.
export function proiezione([a, b, c, d]: Angoli) {
  const dx = b.x - c.x,
    dy = b.y - c.y,
    ex = d.x - c.x,
    ey = d.y - c.y;
  const sx = a.x - b.x + c.x - d.x,
    sy = a.y - b.y + c.y - d.y,
    det = dx * ey - ex * dy;
  const g = (sx * ey - ex * sy) / det,
    h = (dx * sy - sx * dy) / det;
  return (u: number, v: number) => {
    const z = 1 + g * u + h * v;
    return {
      x: (a.x * (1 - u - v) + b.x * (1 + g) * u + d.x * (1 + h) * v) / z,
      y: (a.y * (1 - u - v) + b.y * (1 + g) * u + d.y * (1 + h) * v) / z,
    };
  };
}
