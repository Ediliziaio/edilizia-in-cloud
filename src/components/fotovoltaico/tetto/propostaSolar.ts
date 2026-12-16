import { corpiSolar } from "./corpiSolar";
import { puntoNelPoligono, poligonoNellaFalda } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import {
  coordinateDaMetri,
  metriDaCoordinate,
  type MappaFv,
} from "../../../../supabase/functions/_shared/fvMappa";
import {
  misuraPianoSolarFv,
  misureTettoSolarFv,
  type RasterSolarFv,
} from "@/lib/fotovoltaico/solarRaster";
import { improntaSolar } from "./improntaSolar";

// Fit a rotated rectangle only on isolated, compact roofs. Never bridge courtyards or wings.
import {pianiSolar} from "./pianiSolar";
export function propostaSolar(...args:Parameters<typeof propostaBase>):ReturnType<typeof propostaBase> & {parziale?:number}{
 try{return propostaBase(...args)}catch(e){
 const [m,mask,dsm,pin,data,limite]=args;
 if(!limite && !m.falde.length){
 const parziale=pianiSolar(m,mask,dsm,pin,data);
 if(parziale)return {...parziale,corpi:undefined}
 }
 throw e
 }
}
function propostaBase(
  m: MappaFv,
  mask: RasterSolarFv,
  dsm: RasterSolarFv,
  pin: MappaFv["origine"],
  data?: string,
  limite?: MappaFv["falde"][number],
) {
  const p = mask.pixel(pin);
  // Limita la componente connessa, conservando la maschera originale per la quota a terra.
  let selezione=mask;
  if(limite){
    const pixel=limite.punti.map(v=>mask.pixel(coordinateDaMetri(v,m.origine)));
    if(!puntoNelPoligono(p,pixel)) throw Error("Tocca la copertura dentro il perimetro sulla foto Google Solar.");
    const valori=new Uint8Array(mask.w*mask.h);
    const xs=pixel.map(q=>q.x),ys=pixel.map(q=>q.y);
    const x0=Math.max(0,Math.floor(Math.min(...xs))),x1=Math.min(mask.w,Math.ceil(Math.max(...xs)));
    const y0=Math.max(0,Math.floor(Math.min(...ys))),y1=Math.min(mask.h,Math.ceil(Math.max(...ys)));
    for(let y=y0;y<y1;y++) for(let x=x0;x<x1;x++){
      const i=y*mask.w+x;
      if(mask.valori[i]===1 && puntoNelPoligono({x:x+.5,y:y+.5},pixel))valori[i]=1;
    }
    selezione={...mask,valori};
  }
  const r = improntaSolar(selezione, p.x, p.y);
  if (!r || r.bordo || r.mq < 9)
    throw Error("Seleziona un tetto intero, lontano dai bordi della foto.");
  const points: { x: number; y: number; z: number }[] = [];
  const stride = Math.max(1, Math.floor(Math.sqrt(r.mq / 3000) / mask.passo));
  for (let y = 0; y < mask.h; y += stride)
    for (let x = 0; x < mask.w; x += stride) {
      if (!r.pixels[y * mask.w + x]) continue;
      const gps = mask.gps(x + 0.5, y + 0.5),
        q = dsm.pixel(gps);
      if (q.x < 0 || q.y < 0 || q.x >= dsm.w || q.y >= dsm.h) continue;
      const z = dsm.valori[Math.floor(q.y) * dsm.w + Math.floor(q.x)];
      if (Number.isFinite(z) && z !== dsm.nodata)
        points.push({ ...metriDaCoordinate(gps, m.origine), z });
    }
  if (
    points.length < 80 ||
    points.length * (mask.passo * stride) ** 2 < r.mq * 0.9
  )
    throw Error("Quote insufficienti sulla copertura.");
  const box = (deg: number) => {
    const c = Math.cos((deg * Math.PI) / 180),
      s = Math.sin((deg * Math.PI) / 180);
    let u = Infinity,
      v = Infinity,
      U = -Infinity,
      V = -Infinity;
    for (const { x, y } of points) {
      const a = x * c + y * s,
        b = y * c - x * s;
      u = Math.min(u, a);
      U = Math.max(U, a);
      v = Math.min(v, b);
      V = Math.max(V, b);
    }
    return { c, s, u, v, U, V, area: (U - u) * (V - v) };
  };
  const { c, s, u, v, U, V, area } = Array.from({ length: 90 }, (_, i) =>
    box(i),
  ).sort((a, b) => a.area - b.area)[0];
  if (Math.min(U - u, V - v) < 2)
    throw Error(
      "Contorno complesso o edifici contigui. Traccia il perimetro manualmente.",
    );
  const xy = (a: number, b: number) => ({ x: a * c - b * s, y: a * s + b * c });
  const corpi =
    area > r.mq * 1.08
      ? corpiSolar({ u, U, v, V }, mask.passo, (a, b) => {
          const q = mask.pixel(coordinateDaMetri(xy(a, b), m.origine));
          return (
            q.x >= 0 &&
            q.y >= 0 &&
            q.x < mask.w &&
            q.y < mask.h &&
            !!r.pixels[Math.floor(q.y) * mask.w + Math.floor(q.x)]
          );
        })
      : null;
  // Un vuoto interno esteso (ad esempio un cortile) non è superficie utile.
  const passoInterno = Math.max(0.2, mask.passo, Math.sqrt(area / 5000));
  if (!corpi)
    for (let a = u + 0.6; a < U - 0.6; a += passoInterno) {
      for (let b = v + 0.6; b < V - 0.6; b += passoInterno) {
        const q = mask.pixel(coordinateDaMetri(xy(a, b), m.origine));
        const i = Math.floor(q.y) * mask.w + Math.floor(q.x);
        const delta = Math.max(1, Math.round(0.35 / mask.passo));
        if (
          !r.pixels[i] &&
          !r.pixels[i - delta] &&
          !r.pixels[i + delta] &&
          !r.pixels[i - mask.w * delta] &&
          !r.pixels[i + mask.w * delta]
        )
          throw Error(
            "Zona scoperta all’interno del tetto. Disegna le falde escludendo il vuoto.",
          );
      }
    }
  const rect = (a: number, b: number, A: number, B: number) => [
    xy(a, b),
    xy(A, b),
    xy(A, B),
    xy(a, B),
  ];
  // Median elevation profiles suppress isolated chimneys. Require a sustained drop on both sides.
  const profiles = [0, 1]
    .map((axis) => {
      const bins = Array.from({ length: 21 }, () => [] as number[]);
      for (const { x, y, z } of points) {
        const f = axis
          ? (y * c - x * s - v) / (V - v)
          : (x * c + y * s - u) / (U - u);
        bins[Math.max(0, Math.min(20, Math.floor(f * 21)))].push(z);
      }
      const h = bins.map(
        (b) => b.sort((a, b) => a - b)[Math.floor(b.length / 2)],
      );
      const peak = Math.max(...h.slice(4, 17)),
        i = h.indexOf(peak);
      const rise = Math.min(peak - h[1], peak - h[19]);
      return { axis, f: (i + 0.5) / 21, rise: i >= 4 && i <= 16 ? rise : 0 };
    })
    .sort((a, b) => b.rise - a.rise);
  const { axis, f, rise } = profiles[0],
    x = u + (U - u) * f,
    y = v + (V - v) * f;
  // A padiglione: a parità di pendenza il colmo termina a mezza
  // larghezza dai bordi corti. Su una pianta quadrata resta un solo apice.
  function padiglione() {
    const a = xy(u, v),
      b = xy(U, v),
      c = xy(U, V),
      d = xy(u, V);
    const midX = (u + U) / 2,
      midY = (v + V) / 2;
    const dx = Math.max(0, (U - u - (V - v)) / 2),
      dy = Math.max(0, (V - v - (U - u)) / 2);
    if (Math.max(dx, dy) < Math.max(0.15, mask.passo * stride)) {
      const top = xy(midX, midY);
      return [
        [a, b, top],
        [b, c, top],
        [c, d, top],
        [d, a, top],
      ];
    }
    const l = xy(midX - dx, midY - dy),
      h = xy(midX + dx, midY + dy);
    return dx > 0
      ? [
          [a, b, h, l],
          [b, c, h],
          [c, d, l, h],
          [d, a, l],
        ]
      : [
          [a, b, l],
          [b, c, h, l],
          [c, d, h],
          [d, a, l, h],
        ];
  }
  const quattro = !corpi && profiles.every((t) => t.rise > 0.32);
  const parts = corpi
    ? corpi.map((b) => rect(b.u, b.v, b.U, b.V))
    : quattro
      ? padiglione()
      : rise > 0.32
        ? axis
          ? [rect(u, v, U, y), rect(u, y, U, V)]
          : [rect(u, v, x, V), rect(x, v, U, V)]
        : [rect(u, v, U, V)];
  const falde = parts.map((punti, i) => ({
    punti,
    id: crypto.randomUUID(),
    nome: "Falda " + (i + 1),
    inclinazione: 0,
    azimut: 180,
    inclinazioneStimata: true,
  }));
  if(limite && falde.some(f=>!poligonoNellaFalda(f.punti,limite,0)))
    throw Error("La proposta supera il perimetro. Dividi la falda manualmente.");
  const result = misureTettoSolarFv({ ...m, falde }, dsm, mask, data);
  if (quattro) {
    // Verifica che le quote crescano dal bordo alla sommità per tutti i lati.
    const expected = [180, 90, 0, 270];
    const rotation = (Math.atan2(s, c) * 180) / Math.PI;
    const slopes = result.falde.map((f) => f.inclinazione);
    if (
      Math.min(...slopes) < 5 ||
      Math.max(...slopes) - Math.min(...slopes) > 6 ||
      result.falde.some(
        (f, i) =>
          Math.abs(((f.azimut + rotation - expected[i] + 540) % 360) - 180) >
          12,
      ) ||
      result.falde.some((f) => (f.dislivelloGronda ?? 0) > 0.25)
    ) {
      throw Error(
        "Falde irregolari. Verifica gli spigoli e traccia il colmo manualmente.",
      );
    }
  }
  if (
    result.scarto > 0.22 ||
    (!corpi &&
      result.falde.length === 2 &&
      Math.abs(
        Math.abs(result.falde[0].azimut - result.falde[1].azimut) - 180,
      ) > 30)
  )
    throw Error("Verifica le falde manualmente.");
  return { ...result, corpi: corpi?.length };
}

// Compare like-for-like coverage. Missing pixels must not favour a partially covered slope.
export function valutaFalde(m: MappaFv, energia: RasterSolarFv) {
  return m.falde.map((f) => {
    const samples: number[] = [];
    let richiesti = 0;
    const xs = f.punti.map((p) => p.x),
      ys = f.punti.map((p) => p.y);
    for (let i = 0; i < 24; i++)
      for (let j = 0; j < 24; j++) {
        const p = {
          x:
            Math.min(...xs) +
            ((Math.max(...xs) - Math.min(...xs)) * (i + 0.5)) / 24,
          y:
            Math.min(...ys) +
            ((Math.max(...ys) - Math.min(...ys)) * (j + 0.5)) / 24,
        };
        if (!puntoNelPoligono(p, f.punti)) continue;
        richiesti++;
        const q = energia.pixel(coordinateDaMetri(p, m.origine));
        if (q.x < 0 || q.y < 0 || q.x >= energia.w || q.y >= energia.h)
          continue;
        const z = energia.valori[Math.floor(q.y) * energia.w + Math.floor(q.x)];
        if (Number.isFinite(z) && z >= 0 && z !== energia.nodata)
          samples.push(z);
      }
    return {
      f,
      kwh:
        samples.length >= Math.max(16, richiesti * 0.9)
          ? Math.round(samples.reduce((s, n) => s + n, 0) / samples.length)
          : null,
    };
  });
}

// High local residuals may be skylights, chimneys or noise. Flag them for review only.
export function rilieviDaVerificare(m: MappaFv, dsm: RasterSolarFv) {
  const segnali: { x: number; y: number }[] = [];
  for (const f of m.falde) {
    const punti = f.punti.map((p) =>
      dsm.pixel(coordinateDaMetri(p, m.origine)),
    );
    const xs = punti.map((p) => p.x),
      ys = punti.map((p) => p.y);
    const minX = Math.max(0, Math.floor(Math.min(...xs))),
      maxX = Math.min(dsm.w, Math.ceil(Math.max(...xs)));
    const minY = Math.max(0, Math.floor(Math.min(...ys))),
      maxY = Math.min(dsm.h, Math.ceil(Math.max(...ys)));
    const step = Math.max(
      1,
      Math.ceil(Math.sqrt(((maxX - minX) * (maxY - minY)) / 18000)),
    );
    const samples: { x: number; y: number; z: number }[] = [];
    for (let y = minY; y < maxY; y += step)
      for (let x = minX; x < maxX; x += step) {
        const z = dsm.valori[y * dsm.w + x];
        if (
          !Number.isFinite(z) ||
          z === dsm.nodata ||
          !puntoNelPoligono({ x: x + 0.5, y: y + 0.5 }, punti)
        )
          continue;
        samples.push({ x, y, z });
      }
    let fit;
    try {
      fit = misuraPianoSolarFv(samples);
    } catch {
      continue;
    }
    const alti = samples.filter(
      (p) =>
        p.z - fit.a * p.x - fit.b * p.y - fit.c >
        Math.max(0.35, 4 * fit.scarto),
    );
    const set = new Set(alti.map((p) => p.x + p.y * dsm.w));
    for (const { x, y } of alti) {
      if (
        x + step >= dsm.w ||
        ![step, step * dsm.w, step * (dsm.w + 1)].every((d) =>
          set.has(x + y * dsm.w + d),
        )
      )
        continue;
      const pt = metriDaCoordinate(
        dsm.gps(x + 0.5 + step / 2, y + 0.5 + step / 2),
        m.origine,
      );
      if (segnali.every((s) => Math.hypot(s.x - pt.x, s.y - pt.y) > 1.2))
        segnali.push(pt);
      if (segnali.length >= 24) return segnali;
    }
  }
  return segnali;
}
