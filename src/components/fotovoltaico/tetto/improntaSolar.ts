import type { RasterSolarFv } from "@/lib/fotovoltaico/solarRaster";

// Solo la componente connessa al punto indicato, senza agganciare il vicino.
export function improntaSolar(m: RasterSolarFv, x: number, y: number) {
  const { w, h, valori, passo } = m;
  x = Math.floor(x);
  y = Math.floor(y);
  if (
    !(x >= 0 && x < w && y >= 0 && y < h && passo > 0) ||
    valori[y * w + x] !== 1 ||
    m.nodata === 1
  )
    return null;
  const pixels = new Uint8Array(w * h),
    coda = new Int32Array(w * h);
  let fine = 1,
    bordo = false;
  coda[0] = y * w + x;
  pixels[coda[0]] = 1;
  function visita(i: number) {
    if (!pixels[i] && valori[i] === 1) {
      pixels[i] = 1;
      coda[fine++] = i;
    }
  }
  for (let k = 0; k < fine; k++) {
    const i = coda[k],
      col = i % w;
    if (!col || col === w - 1 || i < w || i >= w * (h - 1)) bordo = true;
    if (col) visita(i - 1);
    if (col < w - 1) visita(i + 1);
    if (i >= w) visita(i - w);
    if (i < w * (h - 1)) visita(i + w);
  }
  return { pixels, bordo, mq: fine * passo * passo };
}
