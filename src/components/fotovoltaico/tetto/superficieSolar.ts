import type { MappaFv } from "../../../../supabase/functions/_shared/fvMappa";
import { metriDaCoordinate } from "../../../../supabase/functions/_shared/fvMappa";
import { puntoNelPoligono } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import type {
  RasterSolarFv,
  MisureTettoSolarFv,
} from "@/lib/fotovoltaico/solarRaster";
import { improntaSolar } from "./improntaSolar";

function chiave(m: Pick<MappaFv, "origine" | "falde">) {
  return JSON.stringify([
    m.origine,
    m.falde.map((f) => [
      f.id,
      f.punti,
      f.inclinazione,
      f.azimut,
      f.dislivelloGronda ?? 0,
    ]),
  ]);
}
// Solo in memoria, separata per geometria e origine. Nessun raster nel preventivo.
let ultima:
  | {
      key: string;
      altezza: number;
      punti: { x: number; y: number; z: number }[];
      indici: number[];
    }
  | undefined;
export function superficieSolar(m?: MappaFv, h?: number) {
  return ultima &&
    m?.fotoSolar &&
    h != null &&
    Math.abs(ultima.altezza - h) < 0.01 &&
    ultima.key === chiave(m)
    ? ultima
    : null;
}
export function preparaSuperficie(
  m: MappaFv,
  r: MisureTettoSolarFv,
  mask: RasterSolarFv,
  dsm: RasterSolarFv,
  pin: MappaFv["origine"],
) {
  if (r.terreno == null || r.altezza == null) return;
  const q = mask.pixel(pin),
    impronta = improntaSolar(mask, q.x, q.y);
  if (!impronta || impronta.bordo) return;
  const step = Math.max(1, Math.ceil(Math.sqrt((mask.w * mask.h) / 100000)));
  const punti: { x: number; y: number; z: number }[] = [],
    indici: number[] = [];
  const w = Math.ceil(mask.w / step);
  for (let y = 0; y < mask.h; y += step)
    for (let x = 0; x < mask.w; x += step) {
      const gps = mask.gps(x + 0.5, y + 0.5),
        p = metriDaCoordinate(gps, m.origine);
      let z = 0;
      if (impronta.pixels[y * mask.w + x]) {
        const a = dsm.pixel(gps);
        if (a.x >= 0 && a.y >= 0 && a.x < dsm.w && a.y < dsm.h) {
          const raw = dsm.valori[Math.floor(a.y) * dsm.w + Math.floor(a.x)];
          if (
            raw !== dsm.nodata &&
            Number.isFinite(raw) &&
            raw - r.terreno > 0 &&
            raw - r.terreno < 200
          )
            z = raw - r.terreno;
        }
        // La posa e la superficie sotto i moduli usano esattamente lo stesso piano.
        const f = r.falde.find((f) => puntoNelPoligono(p, f.punti));
        if (f) {
          const a = (f.azimut * Math.PI) / 180;
          const distanza = (v: typeof p) =>
            v.x * Math.sin(a) + v.y * Math.cos(a);
          z =
            r.altezza +
            (f.dislivelloGronda ?? 0) +
            (Math.max(...f.punti.map(distanza)) - distanza(p)) *
              Math.tan((f.inclinazione * Math.PI) / 180);
        }
      }
      const i = punti.length;
      punti.push({ ...p, z: z - 0.04 });
      if (x && y) indici.push(i - w - 1, i - 1, i, i - w - 1, i, i - w);
    }
  ultima = {
    key: chiave({ ...m, falde: r.falde }),
    altezza: r.altezza,
    punti,
    indici,
  };
}
