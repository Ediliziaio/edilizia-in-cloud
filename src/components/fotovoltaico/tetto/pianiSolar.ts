import {
  misureTettoSolarFv,
  misuraPianoSolarFv,
  type RasterSolarFv,
} from "@/lib/fotovoltaico/solarRaster";
import {
  metriDaCoordinate,
  type MappaFv,
} from "../../../../supabase/functions/_shared/fvMappa";
import {
  areaPoligono,
  puntoNelPoligono,
  poligonoValido,
  type PuntoFv,
} from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { erroreFaldeMappaFv } from "./mappaGeometria";
import { improntaSolar } from "./improntaSolar";

type Campione = PuntoFv & {
  z: number;
  i: number;
  j: number;
  a: number;
  b: number;
};
function inviluppo(ps: Campione[]) {
  const punti = ps.slice().sort((a, b) => a.i - b.i || a.j - b.j);
  function lato(arr: Campione[]) {
    const out: Campione[] = [];
    for (const p of arr) {
      while (out.length >= 2) {
        const a = out[out.length - 2],
          b = out[out.length - 1];
        if ((b.i - a.i) * (p.j - a.j) > (b.j - a.j) * (p.i - a.i)) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  }
  return [...lato(punti), ...lato(punti.reverse())];
}

// Cerca solo porzioni supportate da quote coerenti, senza estrapolare fino alla gronda.
export function pianiSolar(
  m: MappaFv,
  mask: RasterSolarFv,
  dsm: RasterSolarFv,
  pin: MappaFv["origine"],
  data?: string,
) {
  const pp = mask.pixel(pin),
    r = improntaSolar(mask, pp.x, pp.y);
  if (!r || r.bordo || r.mq < 20 || r.mq > 3000) return null;
  const step = Math.max(
    1,
    Math.ceil(Math.max(0.23, Math.sqrt(r.mq / 15000)) / mask.passo),
  );
  const w = Math.ceil(mask.w / step),
    grid = new Map<number, Campione>();
  for (let y = 0; y < mask.h; y += step)
    for (let x = 0; x < mask.w; x += step) {
      if (!r.pixels[y * mask.w + x]) continue;
      const gps = mask.gps(x + 0.5, y + 0.5),
        q = dsm.pixel(gps);
      if (!(q.x >= 0 && q.y >= 0 && q.x < dsm.w && q.y < dsm.h)) continue;
      const z = dsm.valori[Math.floor(q.y) * dsm.w + Math.floor(q.x)];
      if (!Number.isFinite(z) || z === dsm.nodata || z < -500 || z > 9000)
        continue;
      grid.set((y / step) * w + x / step, {
        ...metriDaCoordinate(gps, m.origine),
        z,
        i: x,
        j: y,
        a: NaN,
        b: NaN,
      });
    }
  const d = Math.max(1, Math.round(0.7 / (step * mask.passo)));
  const semi: number[] = [];
  for (const [k, p] of grid) {
    const l = grid.get(k - d),
      h = grid.get(k + d),
      u = grid.get(k - d * w),
      v = grid.get(k + d * w);
    if (!l || !h || !u || !v || l.j !== h.j) continue;
    if (
      Math.max(Math.abs(l.z + h.z - 2 * p.z), Math.abs(u.z + v.z - 2 * p.z)) >
      0.24
    )
      continue;
    const dx = h.x - l.x,
      dy = h.y - l.y,
      ex = v.x - u.x,
      ey = v.y - u.y,
      det = dx * ey - dy * ex;
    p.a = ((h.z - l.z) * ey - (v.z - u.z) * dy) / det;
    p.b = ((v.z - u.z) * dx - (h.z - l.z) * ex) / det;
    if (Math.hypot(p.a, p.b) < 1.5) semi.push(k);
  }
  const visti = new Set<number>(),
    gruppi: Campione[][] = [];
  for (const k of semi) {
    if (visti.has(k)) continue;
    const coda = [k],
      g: Campione[] = [];
    let a = 0,
      b = 0;
    visti.add(k);
    for (let t = 0; t < coda.length; t++) {
      const i = coda[t],
        p = grid.get(i)!;
      g.push(p);
      a += p.a;
      b += p.b;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        const q = grid.get(j);
        if (
          q &&
          !visti.has(j) &&
          Math.abs(q.i - p.i) <= step &&
          Math.hypot(q.a - a / g.length, q.b - b / g.length) < 0.18 &&
          Math.abs(q.z - p.z - p.a * (q.x - p.x) - p.b * (q.y - p.y)) < 0.16
        ) {
          visti.add(j);
          coda.push(j);
        }
      }
    }
    if (g.length >= 20 && g.length * (step * mask.passo) ** 2 >= 4)
      gruppi.push(g);
  }
  const falde: MappaFv["falde"] = [];
  for (const g of gruppi.sort((a, b) => b.length - a.length)) {
    if (falde.length === 12) break;
    let fit;
    try {
      fit = misuraPianoSolarFv(g);
    } catch {
      continue;
    }
    if (fit.scarto > 0.16) continue;
    const hull = inviluppo(g);
    const punti = hull.map(({ x, y }) => ({ x, y }));
    if (
      !poligonoValido(punti) ||
      areaPoligono(punti) > g.length * (step * mask.passo) ** 2 * 1.35
    )
      continue;
    const bordo = hull.map((p) => ({ x: p.i, y: p.j }));
    const xs = hull.map((p) => p.i),
      ys = hull.map((p) => p.j);
    let ok = true;
    const xmax = Math.max(...xs),
      ymax = Math.max(...ys);
    for (let y = Math.min(...ys); ok && y <= ymax; y++)
      for (let x = Math.min(...xs); x <= xmax; x++) {
        if (!r.pixels[y * mask.w + x] && puntoNelPoligono({ x, y }, bordo)) {
          ok = false;
          break;
        }
      }
    if (!ok) continue;
    const f = {
      id: crypto.randomUUID(),
      nome: "Falda " + (falde.length + 1),
      punti,
      inclinazione: 0,
      azimut: 180,
      inclinazioneStimata: true,
    };
    if (!erroreFaldeMappaFv([...falde, f])) falde.push(f);
  }
  const quota = falde.reduce((s, f) => s + areaPoligono(f.punti), 0) / r.mq;
  if (falde.length < 2 || quota < 0.3) return null;
  const result = misureTettoSolarFv({ ...m, falde }, dsm, mask, data);
  if (result.scarto > 0.22) return null;
  return { ...result, parziale: Math.round(quota * 100) };
}
