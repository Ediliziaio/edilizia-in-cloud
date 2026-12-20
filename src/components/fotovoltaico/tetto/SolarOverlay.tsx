import { useMemo } from "react";
import {
  coordinateDaMetri,
  type MappaFv,
} from "../../../../supabase/functions/_shared/fvMappa";
import type { RasterSolarFv } from "@/lib/fotovoltaico/solarRaster";

export function SolarOverlay({
  mask,
  mappa,
  falde,
  energia,
  segnali,
}: {
  segnali: { x: number; y: number }[];
  mask: RasterSolarFv;
  mappa: MappaFv;
  falde: MappaFv["falde"];
  energia?: RasterSolarFv;
}) {
  const colori = useMemo(() => {
    if (!energia) return null;
    const canvas = document.createElement("canvas");
    canvas.width = mask.w;
    canvas.height = mask.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    // Affine registration through three projected corners, including different raster resolutions.
    const a = energia.pixel(mask.gps(0, 0)),
      b = energia.pixel(mask.gps(mask.w, 0)),
      c = energia.pixel(mask.gps(0, mask.h));
    const img = ctx.createImageData(mask.w, mask.h);
    for (let i = 0; i < mask.w * mask.h; i++) {
      if (mask.valori[i] !== 1) continue;
      const u = ((i % mask.w) + 0.5) / mask.w,
        v = (Math.floor(i / mask.w) + 0.5) / mask.h;
      const x = Math.floor(a.x + u * (b.x - a.x) + v * (c.x - a.x)),
        y = Math.floor(a.y + u * (b.y - a.y) + v * (c.y - a.y));
      if (x < 0 || y < 0 || x >= energia.w || y >= energia.h) continue;
      const z = energia.valori[x + y * energia.w];
      if (!Number.isFinite(z) || z < 0 || z === energia.nodata) continue;
      img.data.set(
        z < 800
          ? [20, 85, 180, 185]
          : z < 1200
            ? [9, 171, 150, 185]
            : [253, 184, 30, 190],
        4 * i,
      );
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL();
  }, [mask, energia]);
  if (!mask.pixel) return null;
  return (
    <svg
      className="absolute inset-0 w-full h-full pointer-events-none"
      viewBox={`0 0 ${mask.w} ${mask.h}`}
      aria-label="Anteprima delle falde"
    >
      {colori && <image href={colori} width={mask.w} height={mask.h} />}
      {falde.map((f, i) => (
        <polygon
          key={f.id}
          points={f.punti
            .map((p) => {
              const q = mask.pixel(coordinateDaMetri(p, mappa.origine));
              return q.x + "," + q.y;
            })
            .join(" ")}
          stroke="white"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          fill={i % 2 ? "#ffbb22" : "#0099ff"}
          fillOpacity={colori ? 0 : 0.26}
        />
      ))}
      {segnali.map((p, i) => {
        const q = mask.pixel(coordinateDaMetri(p, mappa.origine));
        return (
          <circle
            key={i}
            cx={q.x}
            cy={q.y}
            r={mask.w * 0.013}
            fill="#ef4444"
            stroke="white"
            strokeWidth={mask.w * 0.004}
          />
        );
      })}
    </svg>
  );
}
