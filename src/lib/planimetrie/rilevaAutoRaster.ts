import { individuaAffacciRaster } from "./affacciRaster";
import type { AutoRaster } from "../../../shared/planimetrie/autoRaster";
import { individuaAutoColorate } from "./autoRasterColorate";
import type { Punto } from "../../../shared/planimetrie/modello";

interface Sagoma {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// Riconosce simboli CAD ortogonali tramite la sezione trasversale del disegno.
// Un riquadro rettangolare, una scritta o un'ellisse semplice non bastano.
function profiloAuto(pixel: Int32Array, n: number, stride: number, b: Sagoma): AutoRaster["lato"] | null {
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1;
  const l = Math.max(w, h), d = Math.min(w, h);
  if (
    d < 20 || l < 52 || l > 620 || l / d < 1.7 || l / d > 3.3 || n / (l * d) < 0.043 || n / (l * d) > 0.42
  ) return null;
  const min = new Int16Array(l).fill(d), max = new Int16Array(l).fill(-1);
  const celle = new Uint8Array(l * d);
  for (let i = 0; i < n; i++) {
    const x = pixel[i] % stride - b.x0, y = Math.floor(pixel[i] / stride) - b.y0;
    const a = w >= h ? x : y, t = w >= h ? y : x;
    min[a] = Math.min(min[a], t);
    max[a] = Math.max(max[a], t);
    celle[a * d + t] = 1;
  }
  const sezione = (a: number) => (max[a] - min[a] + 1) / d;
  const ampiezza = (f: number) => sezione(Math.round((l - 1) * f));
  const centro = ampiezza(0.5);
  if (
    centro < 0.73 || Math.max(ampiezza(0.025), ampiezza(0.975)) > centro - 0.1 ||
    Math.min(ampiezza(0.025), ampiezza(0.975)) < 0.25
  ) return null;
  let centrate = 0, larghe = 0, dettagli = 0;
  for (let a = 0; a < l; a++) {
    if (Math.abs(max[a] + min[a] - (d - 1)) < d * 0.14) centrate++;
    if (sezione(a) >= centro - 0.1) larghe++;
    // Più linee distinte dentro la carrozzeria (vetri, tetto, fiancate).
    let passaggi = 0;
    for (let k = min[a] + 1; k <= max[a]; k++) if (celle[a * d + k] && !celle[a * d + k - 1]) passaggi++;
    if (passaggi >= 4) dettagli++;
  }
  if (centrate <= l * 0.78 || larghe <= l * 0.64 || dettagli <= l * 0.31) return null;
  // Gli specchietti sporgono su entrambi i fianchi e individuano il lato anteriore.
  const specchi: number[] = [];
  for (let a = Math.ceil(l * 0.18); a < l * 0.82; a++) {
    if (sezione(a) > centro + 0.055 && Math.abs(max[a] + min[a] - (d - 1)) < d * 0.10) specchi.push(a);
  }
  if (specchi.length < 2 || specchi[specchi.length - 1] - specchi[0] > l * 0.14) return null;
  const posizioneSpecchi = specchi[Math.floor(specchi.length / 2)] / l;
  if (Math.abs(posizioneSpecchi - 0.5) < 0.05) return null;
  const invertita = posizioneSpecchi > 0.5;
  return w >= h ? (invertita ? "destra" : "sinistra") : (invertita ? "basso" : "alto");
}

/** Assottigliamento Zhang–Suen. Ogni fase usa i vicini prima delle cancellazioni. */
function assottigliaTratti(m: Uint8Array, s: number, delta: number[]): void {
  for (let k = 0; k < 20; k++) {
    let cambiati = 0;
    for (const fase of [0, 1]) {
      const togli: number[] = [];
      for (let i = s; i < m.length - s; i++) {
        if (m[i]) {
          const p = delta.map((d) => m[i + d]), vicini = p.reduce((x, y) => x + y, 0);
          if (vicini < 2 || vicini > 6 || p.filter((v, j) => v && !p[(j + 7) % 8]).length !== 1) continue;
          const [a, c, e, g] = [p[0], p[2], p[4], p[6]];
          if (fase === 0 ? !(a * c * e || c * e * g) : !(a * c * g || a * e * g)) togli.push(i);
        }
      }
      for (const i of togli) m[i] = 0;
      cambiati += togli.length;
    }
    if (!cambiati) break;
  }
}

/** Converte lo scheletro in rami continui e conserva anche i tratti chiusi. */
function seguiTratti(m: Uint8Array, s: number, delta: number[]): number[][] {
  const archi = new Uint8Array(m.length);
  for (let i = s; i < m.length - s; i++) {
    if (m[i]) {
      for (let j = 0; j < 8; j++) {
        if (m[i + delta[j]] && !(j % 2 && (m[i + delta[j - 1]] || m[i + delta[(j + 1) % 8]]))) {
          archi[i] |= 1 << j;
        }
      }
    }
  }
  // Abbina i due rami meglio allineati in ogni biforcazione. Spezzare ogni
  // tratto in quel punto farebbe perdere i tratti brevi del profilo esterno.
  const continua = new Int8Array(m.length * 8).fill(-1);
  for (let p = s; p < m.length - s; p++) {
    if (!archi[p]) continue;
    const direzioni = delta.map((_, j) => j).filter((j) => archi[p] & (1 << j));
    while (direzioni.length >= 2) {
      let indiceA = 0, indiceB = 1, maxAngolo = 0;
      for (let a = 0; a < direzioni.length; a++) {
        for (let b = a + 1; b < direzioni.length; b++) {
          const diff = Math.abs(direzioni[a] - direzioni[b]);
          const angolo = Math.min(diff, 8 - diff);
          if (angolo > maxAngolo) {
            indiceA = a;
            indiceB = b;
            maxAngolo = angolo;
          }
        }
      }
      const [b] = direzioni.splice(indiceB, 1);
      const [a] = direzioni.splice(indiceA, 1);
      continua[p * 8 + a] = b;
      continua[p * 8 + b] = a;
    }
  }
  const linee: number[][] = [];
  function segui(inizio: number, direzione: number) {
    const punti = [inizio];
    let p = inizio, j = direzione;
    while (j >= 0 && (archi[p] & (1 << j))) {
      const avanti = p + delta[j], dietro = (j + 4) % 8;
      archi[p] &= ~(1 << j);
      archi[avanti] &= ~(1 << dietro);
      punti.push(avanti);
      p = avanti;
      j = continua[p * 8 + dietro];
    }
    linee.push(punti);
  }
  for (const anelli of [false, true]) {
    for (let p = s; p < m.length - s; p++) {
      if (!archi[p]) continue;
      for (let j = 0; j < 8; j++) {
        if ((archi[p] & (1 << j)) && (anelli || continua[p * 8 + j] === -1)) segui(p, j);
      }
    }
  }
  return linee;
}

/** Elimina i vertici che distano meno di un pixel dal segmento originario. */
function semplifica(linea: number[], s: number): number[] {
  const tieni = new Set([0, linea.length - 1]);
  const segmenti = [[0, linea.length - 1]];
  while (segmenti.length) {
    const [da, a] = segmenti.pop()!;
    const x0 = linea[da] % s,
      y0 = Math.floor(linea[da] / s),
      dx = linea[a] % s - x0,
      dy = Math.floor(linea[a] / s) - y0;
    let err = 0.72 ** 2, taglio = 0;
    for (let j = da + 1; j < a; j++) {
      const x = linea[j] % s - x0, y = Math.floor(linea[j] / s) - y0;
      const t = Math.max(0, Math.min(1, (x * dx + y * dy) / (dx * dx + dy * dy || 1)));
      const dist = (x - dx * t) ** 2 + (y - dy * t) ** 2;
      if (dist > err) {
        err = dist;
        taglio = j;
      }
    }
    if (taglio) {
      tieni.add(taglio);
      segmenti.push([da, taglio], [taglio, a]);
    }
  }
  return [...tieni].sort((a, b) => a - b).map((j) => linea[j]);
}

// Assottiglia i tratti mantenendone la connettività (Zhang–Suen) e ne segue
// ciascun ramo, così anche specchietti e vetri rimangono visibili in stampa.
function vettorizza(
  pixel: Int32Array,
  n: number,
  stride: number,
  b: Sagoma,
  lato: AutoRaster["lato"],
): Punto[][] {
  const w = b.x1 - b.x0 + 1, h = b.y1 - b.y0 + 1, s = w + 2;
  const m = new Uint8Array(s * (h + 2));
  for (let i = 0; i < n; i++) {
    m[(Math.floor(pixel[i] / stride) - b.y0 + 1) * s + pixel[i] % stride - b.x0 + 1] = 1;
  }
  const delta = [-s, -s + 1, 1, s + 1, s, s - 1, -1, -s - 1];
  assottigliaTratti(m, s, delta);
  const linee = seguiTratti(m, s, delta);
  const arrotonda = (v: number) => Math.round(v * 10000) / 10000;
  const tratti: Punto[][] = [];
  let totale = 0;
  for (const l of linee.sort((a, b) => b.length - a.length)) {
    const punti = semplifica(l, s);
    // Per i disegni troppo complessi resta disponibile la lettura ordinaria del documento.
    if (tratti.length === 256 || totale + punti.length > 2400) return [];
    tratti.push(punti.map((p) => {
      const x = (p % s - 1) / (w - 1) - 0.5, y = (Math.floor(p / s) - 1) / (h - 1) - 0.5;
      const segno = lato === "destra" || lato === "basso" ? -1 : 1;
      return w >= h
        ? { x: arrotonda(-y * segno), y: arrotonda(-x * segno) }
        : { x: arrotonda(x * segno), y: arrotonda(-y * segno) };
    }));
    totale += punti.length;
  }
  return tratti;
}

/** Input grigio a un byte per pixel. I candidati sono confermati sul server dal locale e dalla scala. */
export function individuaAutoRaster(grigi: Uint8Array, w: number, h: number): AutoRaster[] {
  if (w * h !== grigi.length || w < 20 || h < 20 || w * h > 2400 ** 2) return [];
  const auto: AutoRaster[] = [];
  cercaAllaSoglia(grigi, w, h, 210, auto);
  cercaAllaSoglia(grigi, w, h, 240, auto);
  return auto;
}

function cercaAllaSoglia(grigi: Uint8Array, w: number, h: number, soglia: number, auto: AutoRaster[]) {
  const s = w + 2, m = new Uint8Array(s * (h + 2));
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (grigi[y * w + x] < soglia) m[(y + 1) * s + x + 1] = 1;
  }
  // Una coda riusata per tutte le componenti connesse a otto vicini.
  const coda = new Int32Array(w * h), delta = [-s - 1, -s, -s + 1, -1, 1, s - 1, s, s + 1];

  for (let i = s; i < m.length - s && auto.length < 16; i++) {
    if (!m[i]) continue;
    let n = 1;
    coda[0] = i;
    m[i] = 0;
    const b: Sagoma = { x0: s, y0: h + 2, x1: 0, y1: 0 };
    for (let j = 0; j < n; j++) {
      const p = coda[j], x = p % s, y = Math.floor(p / s);
      b.x0 = Math.min(x, b.x0);
      b.x1 = Math.max(x, b.x1);
      b.y0 = Math.min(y, b.y0);
      b.y1 = Math.max(y, b.y1);
      for (const d of delta) {
        if (m[p + d]) {
          m[p + d] = 0;
          coda[n++] = p + d;
        }
      }
    }
    if (n < 120) continue;
    if (soglia > 210) {
      // Una seconda lettura recupera solo inchiostro tenue su fondo chiaro.
      // Ignora le componenti scure anche quando a soglia alta cambiano contorno.
      let tenui = 0;
      for (let j = 0; j < n; j++) {
        const indice = coda[j];
        if (grigi[(Math.floor(indice / s) - 1) * w + indice % s - 1] >= 210) tenui++;
      }
      if (tenui < n / 2) continue;
    }
    const lato = profiloAuto(coda, n, s, b);
    if (!lato) continue;
    const box: AutoRaster["box"] = [(b.x0 - 1) / w * 1000, (b.y0 - 1) / h * 1000, b.x1 / w * 1000, b.y1 / h * 1000];
    if (soglia > 210 && auto.some(({ box: [x, y, dx, dy] }) =>
      (box[0] + box[2]) / 2 >= x && (box[0] + box[2]) / 2 <= dx &&
      (box[1] + box[3]) / 2 >= y && (box[1] + box[3]) / 2 <= dy)) continue;
    const tratti = vettorizza(coda, n, s, b, lato);
    if (tratti.length < 5) continue;
    auto.push({
      box,
      lato,
      tratti,
    });
  }

}

export function individuaAutoRasterRgba(data: Uint8ClampedArray, w: number, h: number): AutoRaster[] {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 20 || h < 20 || w * h > 2400 ** 2 || data.length !== w * h * 4) return [];
  return autoRgbaConGrigi(data, grigiRaster(data), w, h);
}

function grigiRaster(data: Uint8ClampedArray) {
  const gray = new Uint8Array(data.length / 4);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  }
  return gray;
}

function autoRgbaConGrigi(data: Uint8ClampedArray, gray: Uint8Array, w: number, h: number) {
  const auto = individuaAutoRaster(gray, w, h);
  const colorate = individuaAutoColorate(data, w, h, vettorizza);
  for (const candidata of colorate) {
    const [x, y, dx, dy] = candidata.box;
    if (auto.some(({ box }) => {
      const sovrapposta = Math.max(0, Math.min(dx, box[2]) - Math.max(x, box[0])) *
        Math.max(0, Math.min(dy, box[3]) - Math.max(y, box[1]));
      return sovrapposta > Math.min((dx - x) * (dy - y), (box[2] - box[0]) * (box[3] - box[1])) / 2;
    })) continue;
    if (auto.length < 16) auto.push(candidata);
  }
  return auto;
}

async function rasterDelFoglio(file: Blob): Promise<ImageData | null> {
  const img = await createImageBitmap(file);
  try {
    const k = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k);
    c.height = Math.round(img.height * k);
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return ctx.getImageData(0, 0, c.width, c.height);
  } finally {
    img.close();
  }
}

export async function leggiAutoDisegnate(file: Blob): Promise<AutoRaster[]> {
  const raster = await rasterDelFoglio(file);
  return raster ? individuaAutoRasterRgba(raster.data, raster.width, raster.height) : [];
}

/** Un'unica decodifica per le verifiche locali e i simboli auto suggeriti all'AI. */
export async function leggiRiscontriRaster(file: Blob, conAuto: boolean) {
  const raster = await rasterDelFoglio(file);
  if (!raster) return { auto: [], affacci: [] };
  const { data, width, height } = raster, grigi = grigiRaster(data);
  return {
    auto: conAuto ? autoRgbaConGrigi(data, grigi, width, height) : [],
    affacci: individuaAffacciRaster(grigi, width, height),
  };
}
