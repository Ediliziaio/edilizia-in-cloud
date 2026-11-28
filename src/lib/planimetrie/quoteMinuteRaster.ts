import { MASSIMO_QUOTE_OCR } from "../../../shared/planimetrie/quoteOcr";
import { readPlanLocally } from "../preventivi/planReading";
import type { QuotaAperturaLetta } from "./quoteApertureTavola";
import type { AreaTavola } from "./tavolaTecnica";

interface Rettangolo { x: number; y: number; w: number; h: number }
interface Coppia { prima: Rettangolo; seconda: Rettangolo; verticale: boolean; zona: AreaTavola }
const trasponi = ({ x, y, w, h }: Rettangolo): Rettangolo => ({ x: y, y: x, w: h, h: w });

/** Cerca piccoli gruppi di inchiostro. Il testo e l'ordine delle cifre vengono letti successivamente. */
function componenti(data: Uint8ClampedArray, w: number, h: number) {
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) {
    const k = 4 * i;
    mask[i] = Number((data[k] * 3 + data[k + 1] * 6 + data[k + 2]) < 1500 && data[k + 3] > 170);
  }
  const stack = new Int32Array(mask.length);
  const rettangoli: Rettangolo[] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    let left = w, top = h, right = 0, bottom = 0, n = 1;
    mask[i] = 0;
    stack[0] = i;
    while (n) {
      const p = stack[--n], x = p % w, y = Math.floor(p / w);
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
      for (let yy = Math.max(0, y - 1); yy <= Math.min(y + 1, h - 1); yy++) {
        for (let xx = Math.max(0, x - 1); xx <= Math.min(x + 1, w - 1); xx++) {
          const index = yy * w + xx;
          if (!mask[index]) continue;
          mask[index] = 0;
          stack[n++] = index;
        }
      }
    }
    const rw = right - left + 1, rh = bottom - top + 1;
    if (Math.min(rw, rh) >= 2 && Math.max(rw, rh) >= 5 && Math.max(rw, rh) <= 30) {
      rettangoli.push({ x: left, y: top, w: rw, h: rh });
    }
  }
  return rettangoli;
}

function righeNumeriche(lista: Rettangolo[]) {
  const bande = new Map<number, Rettangolo[]>();
  for (const r of lista) {
    if (r.w >= 2.8 * r.h) continue;
    const banda = bande.get(r.y);
    if (banda) banda.push(r); else bande.set(r.y, [r]);
  }
  const righe: Rettangolo[] = [];
  for (const [y, gruppo] of bande) {
    const vicini = [...(bande.get(y - 1) ?? []), ...gruppo, ...(bande.get(y + 1) ?? [])].sort((a, b) => a.x - b.x);
    for (const primo of gruppo) {
      const allineati = vicini.filter(r => Math.abs(r.y + r.h - primo.y - primo.h) <= 1 && Math.abs(r.x - primo.x) <= primo.h * 7);
      const unibili = (a: Rettangolo, b: Rettangolo) => b.x >= a.x + a.w && b.x - a.x - a.w <= primo.h * 0.56;
      if (allineati.some(r => unibili(r, primo))) continue;
      let ultimo = primo, sopra = primo.y, sotto = primo.y + primo.h, n = 1;
      for (const r of allineati) {
        if (!unibili(ultimo, r)) continue;
        ultimo = r; n++;
        sopra = Math.min(sopra, r.y); sotto = Math.max(sotto, r.y + r.h);
      }
      const w = ultimo.x + ultimo.w - primo.x, h = sotto - sopra;
      if (n <= 3 && w >= h * 1.35 && w <= h * 3.15) righe.push({ x: primo.x, y: sopra, w, h });
    }
  }
  return righe.sort((a, b) => a.y - b.y);
}

export function individuaCoppieMinute(data: ImageData) {
  const { width, height } = data;
  const gruppi = componenti(data.data, width, height);
  // Nelle scansioni retinate il rumore può produrre migliaia di falsi caratteri.
  if (gruppi.length > 8000) return [];
  const coppie: Coppia[] = [];
  for (const verticale of [false, true]) {
    const righe = righeNumeriche(verticale ? gruppi.map(trasponi) : gruppi);
    for (let i = 0; i < righe.length; i++) {
      const a = righe[i];
      let b: Rettangolo | undefined;
      for (let j = i + 1; j < righe.length && righe[j].y <= a.y + 3 * a.h; j++) {
        const r = righe[j];
        if (r.y <= a.y + a.h || Math.abs(r.h - a.h) > 1 ||
          Math.abs(a.x + a.w / 2 - r.x - r.w / 2) > Math.max(a.w, r.w) * 0.42) continue;
        if (b) { b = undefined; break; }
        b = r;
      }
      if (!b || Math.max(a.w / a.h, b.w / b.h) < 1.95) continue;
      const prima = verticale ? trasponi(a) : a, seconda = verticale ? trasponi(b) : b;
      const x = Math.min(prima.x, seconda.x), y = Math.min(prima.y, seconda.y);
      const zona = { x: x / width, y: y / height,
        larghezza: (Math.max(prima.x + prima.w, seconda.x + seconda.w) - x) / width,
        altezza: (Math.max(prima.y + prima.h, seconda.y + seconda.h) - y) / height };
      coppie.push({ prima, seconda, zona, verticale });
    }
  }
  return coppie;
}

/** I marcatori X e H sono leggibili anche a 180°. Le sole cifre sono quelle del foglio. */
function disegnaGruppo(ctx: CanvasRenderingContext2D, src: HTMLCanvasElement, r: Rettangolo, x: number, y: number, angolo: number) {
  const ruotato = Math.abs(angolo % Math.PI) > 0.1;
  const larghezza = Math.round((ruotato ? r.h / r.w : r.w / r.h) * 24);
  ctx.save();
  ctx.translate(x + larghezza / 2, y + 12);
  ctx.rotate(angolo);
  const w = ruotato ? 24 : larghezza, h = ruotato ? larghezza : 24;
  ctx.drawImage(src, r.x, r.y, r.w, r.h, -w / 2, -h / 2, w, h);
  ctx.restore();
  return larghezza;
}

/** Chiave locale al singolo foglio. Per ogni scritta conserva orientamento,
 * interlinea, dimensioni e tutti i pixel d'inchiostro delle due righe. */
function improntaCoppia({ prima, seconda, verticale }: Coppia, raster: ImageData) {
  const maschera = (r: Rettangolo) => {
    let bits = "";
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const k = 4 * (y * raster.width + x);
        bits += raster.data[k] * 3 + raster.data[k + 1] * 6 + raster.data[k + 2] < 1500 ? "1" : "0";
      }
    }
    return `${r.w}x${r.h}:${bits}`;
  };
  const interlinea = verticale ? seconda.x - prima.x : seconda.y - prima.y;
  return [verticale, interlinea, maschera(prima), maschera(seconda)].join("|");
}

export async function leggiCoppieMinute(immagine: ImageBitmap, giaLette: QuotaAperturaLetta[], signal: AbortSignal) {
  const sorgente = document.createElement("canvas");
  const scala = Math.min(1, 2000 / Math.max(immagine.width, immagine.height));
  sorgente.width = Math.max(1, Math.round(immagine.width * scala));
  sorgente.height = Math.max(1, Math.round(immagine.height * scala));
  const ctx = sorgente.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, sorgente.width, sorgente.height);
  ctx.drawImage(immagine, 0, 0, sorgente.width, sorgente.height);
  const raster = ctx.getImageData(0, 0, sorgente.width, sorgente.height);
  const coppie = individuaCoppieMinute(raster).filter(({ zona: z }) =>
    !giaLette.some(({ zona: nota }) => Math.abs(z.x + z.larghezza / 2 - nota.x - nota.larghezza / 2) < nota.larghezza * 0.55
      && Math.abs(z.y + z.altezza / 2 - nota.y - nota.altezza / 2) < nota.altezza * 0.55)).slice(0, MASSIMO_QUOTE_OCR);
  const letture = coppie.map(() => new Set<string>());
  const pagina = document.createElement("canvas");
  const lotto = 8;
  for (let inizio = 0; inizio < coppie.length; inizio += lotto) {
    const gruppo = coppie.slice(inizio, inizio + lotto);
    const testi = letture.slice(inizio, inizio + lotto);
    let recuperabili: number[] = [];
    for (const passata of [0, 1, 2, 3]) {
      const inversa = passata % 2 === 1;
      const recupero = passata >= 2;
      const tutti = gruppo.map((_, i) => i);
      if (passata === 2) recuperabili = tutti.filter(i => !testi[i].size);
      const indici = recupero ? recuperabili : tutti;
      if (!indici.length) break;
      signal.throwIfAborted();
      pagina.width = 300; pagina.height = 64 * indici.length;
      const d = pagina.getContext("2d");
      if (!d) break;
      d.fillStyle = "white"; d.fillRect(0, 0, pagina.width, pagina.height);
      d.fillStyle = "black"; d.font = "26px Helvetica, sans-serif";
      d.imageSmoothingQuality = "high";
      indici.forEach((indice, i) => {
        const { prima, seconda, verticale } = gruppo[indice];
        const y = i * 64 + 15;
        const angolo = (verticale ? Math.PI / 2 : 0) + (inversa ? Math.PI : 0);
        let x = 40;
        d.fillText(recupero ? "L" : "X", x, y + 23); x += 22;
        x += disegnaGruppo(d, sorgente, inversa ? seconda : prima, x, y, angolo) + 3;
        d.fillText("H", x, y + 23); x += 23;
        x += disegnaGruppo(d, sorgente, inversa ? prima : seconda, x, y, angolo) + 3;
        d.fillText(recupero ? "cm" : "X", x, y + 23);
      });
      try {
        const png = await new Promise<Blob | null>(resolve => pagina.toBlob(resolve, "image/png"));
        if (!png) continue;
        const { lines } = await readPlanLocally(png, 1, signal, true);
        for (const { text, confidence, bbox: [, y, , h] } of lines) {
          const schema = recupero ? /^L([1-9]\d{1,2})H([1-9]\d{1,2})cm$/i : /^[X×]([1-9]\d{1,2})H([1-9]\d{1,2})[X×]$/i;
          const quota = schema.exec(text.replace(/\s/g, ""));
          const riga = Math.floor((y + h / 2) * indici.length);
          if (quota && confidence >= 0.7 && Number(quota[1]) >= 30 && Number(quota[2]) >= 30 &&
              Math.floor(y * indici.length) === riga && Math.floor((y + h) * indici.length) === riga) {
            testi[indici[riga]]?.add(`${quota[1]}/${quota[2]}`);
          }
        }
      } catch { signal.throwIfAborted(); }
    }
  }
  return quoteConcordiSulRaster(coppie, letture, raster);
}

export function quoteConcordiSulRaster(coppie: Coppia[], letture: Set<string>[], raster: ImageData) {
  const chiavi = coppie.map(c => improntaCoppia(c, raster));
  const ripetizioni = new Map<string, string[]>();
  letture.forEach((testi, i) => {
    if (testi.size) ripetizioni.set(chiavi[i], [...(ripetizioni.get(chiavi[i]) ?? []), ...testi]);
  });
  return coppie.flatMap(({ zona }, i) => {
    const riscontri = ripetizioni.get(chiavi[i]) ?? [];
    // Completa una lettura vuota solo se altre due scritte identiche, lette
    // indipendentemente sullo stesso foglio, concordano. Qualsiasi dissenso la esclude.
    if (new Set(riscontri).size !== 1 || (!letture[i].size && riscontri.length < 2)) return [];
    return [{ testo: riscontri[0], zona }];
  });
}
