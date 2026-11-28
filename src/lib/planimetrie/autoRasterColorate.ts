import type { AutoRaster } from "../../../shared/planimetrie/autoRaster";

type Sagoma = { x0: number; y0: number; x1: number; y1: number };
type Vettorizza = (pixel: Int32Array, n: number, stride: number, b: Sagoma, lato: AutoRaster["lato"]) => AutoRaster["tratti"];

function cofanoAllInizio(l: number, d: number, sinistra: Int16Array, destra: Int16Array,
  scuro: (asse: number, trasversale: number) => boolean): boolean | null {
  const primo = Math.ceil(d * .31), ultimo = d - 1 - primo;
  const traverse: number[] = [];
  let inizio = -1;
  for (let a = Math.ceil(.065 * l); a <= Math.floor(.935 * l); a++) {
    let tratti = 0;
    for (let t = primo; t <= ultimo; t++) if (scuro(a, t)) tratti++;
    if (tratti >= .5 * (ultimo - primo + 1)) {
      if (inizio < 0) inizio = a;
    } else if (inizio >= 0) {
      traverse.push((inizio + a - 1) / (2 * (l - 1)));
      inizio = -1;
    }
  }
  if (traverse.length !== 4) return null;
  const [vetro1, tetto1, tetto2, vetro2] = traverse;
  const vicino = Math.min(vetro1, 1 - vetro2), lontano = Math.max(vetro1, 1 - vetro2);
  if (tetto1 - vetro1 < .045 || tetto1 - vetro1 > .16 || vetro2 - tetto2 < .045 || vetro2 - tetto2 > .16 || tetto2 - tetto1 < .22 || tetto2 - tetto1 > .50 ||
    vicino < .07 || vicino > .22 || lontano < .21 || lontano > .40 || lontano - vicino < .085) return null;
  // Il tetto è delimitato da linee interne longitudinali su entrambi i fianchi.
  let righeTetto = 0, bordiTetto = 0;
  for (let j = Math.ceil((tetto1 + .02) * l); j < (tetto2 - .02) * l; j++) {
    const margine = Math.max(2, Math.round(d * .07));
    let sx = false, dx = false;
    for (let t = margine; t < d * .28; t++) {
      if (scuro(j, sinistra[j] + t)) sx = true;
      if (scuro(j, destra[j] - t)) dx = true;
    }
    righeTetto++;
    if (sx && dx) bordiTetto++;
  }
  if (bordiTetto < .70 * righeTetto) return null;
  const davantiAllInizio = vetro1 > 1 - vetro2;
  // Le due fughe del cofano convergono verso il muso.
  const bordoCofano = (da: number, fino: number) => {
    const campioni: number[] = [];
    for (let i = Math.ceil(lontano * l * da); i <= lontano * l * fino; i++) {
      const j = davantiAllInizio ? i : l - i - 1;
      let sx = -1, dx = -1;
      for (let t = Math.max(1, Math.floor(d * .07)); t < d * .40; t++) {
        if (scuro(j, t)) sx = t;
        if (scuro(j, d - 1 - t)) dx = t;
      }
      if (sx >= 0 && dx >= 0) campioni.push(sx + dx);
    }
    return campioni.length > 1 ? campioni.sort((x, y) => x - y)[Math.floor(campioni.length / 2)] : null;
  };
  const punta = bordoCofano(.22, .43), base = bordoCofano(.57, .80);
  if (punta === null || base === null || punta - base < Math.max(2, .09 * d)) return null;
  return davantiAllInizio;
}

/** Carrozzerie piene, con due vetri separati dal tetto e il cofano più lungo del bagagliaio. */
export function individuaAutoColorate(rgba: Uint8ClampedArray, w: number, h: number, vettorizza: Vettorizza): AutoRaster[] {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 20 || h < 20 || w * h > 2400 ** 2 || rgba.length !== w * h * 4) return [];
  const s = w + 2, maschera = new Uint8Array(s * (h + 2));
  const luminanza = new Uint8Array(maschera.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 4 * (y * w + x), k = (y + 1) * s + x + 1;
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    luminanza[k] = (77 * r + 150 * g + 29 * b) >> 8;
    if (rgba[i + 3] >= 240 && Math.max(r, g, b) - Math.min(r, g, b) >= 25) maschera[k] = 1;
  }
  const auto: AutoRaster[] = [], coda = new Int32Array(w * h), vicini = [-1, 1, -s, s];
  for (let i = s; i < maschera.length - s && auto.length < 16; i++) {
    if (!maschera[i]) continue;
    let n = 1;
    coda[0] = i;
    maschera[i] = 0;
    const b = { x0: s, x1: 0, y0: h + 2, y1: 0 };
    for (let j = 0; j < n; j++) {
      const k = coda[j], x = k % s, y = Math.floor(k / s);
      b.x0 = Math.min(b.x0, x);
      b.x1 = Math.max(b.x1, x);
      b.y0 = Math.min(b.y0, y);
      b.y1 = Math.max(b.y1, y);
      for (const d of vicini) if (maschera[k + d]) {
        maschera[k + d] = 0;
        coda[n++] = k + d;
      }
    }
    const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
    const l = Math.max(bw, bh), d = Math.min(bw, bh);
    if (d < 18 || l < 44 || l > 620 || l / d < 1.75 || l / d > 3.35 || n < .75 * bw * bh) continue;
    const orizzontale = bw >= bh;
    const sinistra = new Int16Array(l).fill(d), destra = new Int16Array(l).fill(-1);
    const istogramma = new Uint32Array(256);
    for (let j = 0; j < n; j++) {
      const k = coda[j], x = k % s - b.x0, y = Math.floor(k / s) - b.y0;
      const a = orizzontale ? x : y, t = orizzontale ? y : x;
      sinistra[a] = Math.min(sinistra[a], t);
      destra[a] = Math.max(destra[a], t);
      istogramma[luminanza[k]]++;
    }
    const ampiezza = (f: number) => {
      const a = Math.round(f * (l - 1));
      return (destra[a] - sinistra[a] + 1) / d;
    };
    // Estremità rastremate e fianchi centrati per escludere mobili e campiture rettangolari.
    if (Math.min(ampiezza(.3), ampiezza(.5), ampiezza(.7)) < .82 ||
      Math.max(ampiezza(.025), ampiezza(.975)) > .84 ||
      sinistra.filter((v, a) => Math.abs(v + destra[a] - d + 1) < d * .17).length < l * .8) continue;
    let chiari = 0, fondo = 255;
    while (fondo > 0 && chiari + istogramma[fondo] < n * .23) chiari += istogramma[fondo--];
    const soglia = fondo - Math.max(22, fondo * .13);
    const indice = (a: number, t: number) => orizzontale ? (b.y0 + t) * s + b.x0 + a : (b.y0 + a) * s + b.x0 + t;
    const scuro = (a: number, t: number) => luminanza[indice(a, t)] <= soglia;
    const davantiAllInizio = cofanoAllInizio(l, d, sinistra, destra, scuro);
    if (davantiAllInizio === null) continue;
    const lato = orizzontale ? (davantiAllInizio ? "sinistra" : "destra") : (davantiAllInizio ? "alto" : "basso");
    // Un bordo nero può sporgere dalla componente cromatica. Prendi i segni
    // adiacenti e normalizzali sul riquadro che effettivamente li contiene.
    const bordi = { ...b };
    let segni = 0;
    for (let j = -2; j < l + 2; j++) {
      const sezione = Math.max(0, Math.min(l - 1, j));
      for (let t = sinistra[sezione] - 2; t <= destra[sezione] + 2; t++) {
        const x = b.x0 + (orizzontale ? j : t), y = b.y0 + (orizzontale ? t : j);
        if (x < 1 || x > w || y < 1 || y > h) continue;
        // Anche dove il JPEG schiarisce il tratto nero, lo stacco tra tinta e carta
        // descrive il fianco della vettura. Includi soltanto il contorno osservato.
        const nellaSagoma = (riga: number) => riga >= 0 && riga < l && t >= sinistra[riga] && t <= destra[riga];
        const bordoTinta = nellaSagoma(j) && (t === sinistra[j] || t === destra[j] || !nellaSagoma(j - 1) || !nellaSagoma(j + 1));
        if (!bordoTinta && !scuro(j, t)) continue;
        coda[segni++] = indice(j, t);
        bordi.x0 = Math.min(bordi.x0, x);
        bordi.x1 = Math.max(bordi.x1, x);
        bordi.y0 = Math.min(bordi.y0, y);
        bordi.y1 = Math.max(bordi.y1, y);
      }
    }
    const tratti = vettorizza(coda, segni, s, bordi, lato);
    if (tratti.length >= 5) auto.push({
      box: [(bordi.x0 - 1) / w * 1000, (bordi.y0 - 1) / h * 1000, bordi.x1 / w * 1000, bordi.y1 / h * 1000],
      lato, tratti,
    });
  }
  return auto;
}
