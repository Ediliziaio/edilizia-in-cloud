import type { Telecamera3D } from "./tred";
export type PuntoRegia = [number, number];
export function valido(t: unknown): t is PuntoRegia[] {
  return (
    Array.isArray(t) &&
    t.length >= 2 &&
    t.length <= 256 &&
    t.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1),
    ) &&
    t.some((p) => Math.hypot(p[0] - t[0][0], p[1] - t[0][1]) >= 0.04)
  );
}
export function direzione(t: PuntoRegia[]) {
  const dx = t[t.length - 1][0] - t[0][0];
  return Math.abs(dx) < 0.06 ? "zoom" : dx > 0 ? "destra" : "sinistra";
}
// Parametro in distanza sul fotogramma, indipendente dalla frequenza del puntatore.
export function lungo(t: PuntoRegia[], k: number, aspect: number): PuntoRegia {
  const d = [0];
  for (let i = 1; i < t.length; i++)
    d.push(
      d[i - 1] +
        Math.hypot((t[i][0] - t[i - 1][0]) * aspect, t[i][1] - t[i - 1][1]),
    );
  const s = k * d[d.length - 1];
  for (let i = 1; i < t.length; i++)
    if (d[i] >= s && d[i] > d[i - 1]) {
      const u = (s - d[i - 1]) / (d[i] - d[i - 1]);
      return [
        t[i - 1][0] * (1 - u) + t[i][0] * u,
        t[i - 1][1] * (1 - u) + t[i][1] * u,
      ];
    }
  return t[t.length - 1];
}
// Raggio prospettico del punto indicato sulla vista di riferimento.
export function inquadra(
  c: Telecamera3D,
  t: PuntoRegia[],
  k: number,
  aspect: number,
): Telecamera3D {
  const [u, v] = lungo(t, k, aspect);
  const [x, y, z] = c.posizione;
  const a = c.guarda[0] - x,
    b = c.guarda[1] - y,
    d = c.guarda[2] - z;
  const h = Math.hypot(a, d),
    l = Math.hypot(h, b);
  if (h < 1e-6) return c;
  const scala = Math.tan((c.fov * Math.PI) / 360);
  const dx = (2 * u - 1) * aspect * scala * l,
    dy = (1 - 2 * v) * scala;
  return {
    ...c,
    guarda: [
      x + a - (d * dx) / h - (a * b * dy) / h,
      y + b + h * dy,
      z + d + (a * dx) / h - (d * b * dy) / h,
    ],
    fov: c.fov * (direzione(t) === "zoom" ? 1 - 0.18 * k : 1),
  };
}
