import { useEffect, useRef, useState } from "react";
import type { RasterSolarFv } from "@/lib/fotovoltaico/solarRaster";
import { improntaSolar } from "./improntaSolar";

export function FvImpronta({
  mask,
  rgb,
  posizione,
  onPunto,
}: {
  onPunto?: (p: { lat: number; lng: number }) => void;
  mask: RasterSolarFv;
  rgb: Pick<RasterSolarFv, "gps" | "w" | "h">;
  posizione: { lat: number; lng: number };
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const nota = useRef<HTMLDivElement>(null);
  const [punto, seleziona] = useState<{ lat: number; lng: number } | null>(
    null,
  );
  useEffect(() => {
    const setNota = (testo: string) => { if (nota.current) nota.current.textContent = testo; };
    setNota("");
    if (!canvas.current || !mask.pixel || !mask.valori) return;
    const ctx = canvas.current.getContext("2d");
    if (!ctx) return;
    const { w, h } = mask;
    ctx.clearRect(0, 0, w, h);
    const a = mask.pixel(rgb.gps(0, 0)),
      b = mask.pixel(rgb.gps(rgb.w, 0)),
      c = mask.pixel(rgb.gps(0, rgb.h));
    if (
      Math.max(
        Math.abs(a.x),
        Math.abs(a.y),
        Math.abs(b.x - w),
        Math.abs(b.y),
        Math.abs(c.x),
        Math.abs(c.y - h),
      ) > 1
    ) {
      setNota(
        "Foto e rilevamento disallineati. Verifica il perimetro manualmente.",
      );
      return;
    }
    const p = mask.pixel(punto ?? posizione);
    const r = improntaSolar(mask, p.x, p.y);
    if (!r) {
      setNota(
        "Nessuna copertura nel punto selezionato. Tocca il tetto nella foto.",
      );
      return;
    }
    const img = ctx.createImageData(w, h);
    r.pixels.forEach((v, i) => {
      if (!v) return;
      const edge =
        !r.pixels[i - 1] ||
        !r.pixels[i + 1] ||
        !r.pixels[i - w] ||
        !r.pixels[i + w];
      img.data.set([30, 235, 172, edge ? 255 : 68], 4 * i);
    });
    ctx.putImageData(img, 0, 0);
    setNota(
      r.bordo
        ? "Copertura tagliata dal bordo. Verifica l’intero edificio."
        : Math.round(r.mq) +
            " m² in pianta · verifica eventuali tetti contigui. La superficie utile dipende da falde e ostacoli.",
    );
  }, [mask, rgb, posizione.lat, posizione.lng, punto]);
  return (
    <>
      <div
        className="absolute inset-x-0 top-0"
        style={{ aspectRatio: rgb.w + "/" + rgb.h }}
      >
        <canvas
          ref={canvas}
          width={mask.w}
          height={mask.h}
          className="absolute inset-0 h-full w-full cursor-crosshair"
          aria-label="Copertura individuata sulla foto"
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const scelto = rgb.gps(
              ((e.clientX - box.left) * rgb.w) / box.width,
              ((e.clientY - box.top) * rgb.h) / box.height,
            );
            seleziona(scelto);
            onPunto?.(scelto);
          }}
        />
        <div className="absolute left-2 top-2 rounded bg-slate-950/85 px-2 py-1 text-xs text-white pointer-events-none">
          Tocca il tetto per selezionarlo
        </div>
      </div>
      <div ref={nota} role="status" className="mt-1 text-xs text-slate-700" />
    </>
  );
}
