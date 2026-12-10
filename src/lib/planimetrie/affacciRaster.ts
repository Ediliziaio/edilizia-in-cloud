import type { VerificaLettura, ZonaFotoDocumento } from "../../../shared/planimetrie/letturaTipi";
import type { Planimetria } from "../../../shared/planimetrie/modello";

interface Segmento { inizio: number; fine: number }
type Pixel = (x: number, y: number) => boolean;

function frazione(da: number, a: number, prova: (n: number) => boolean) {
  const passo = Math.max(1, Math.floor((a - da) / 100));
  let presenti = 0, totale = 0;
  for (let i = Math.ceil(da); i <= a; i += passo) {
    totale++;
    if (prova(i)) presenti++;
  }
  return totale ? presenti / totale : 0;
}

/** I due fianchi devono proseguire ciascuno su due tratti separati, fino alla facciata. */
function fiancoDoppio(pixel: Pixel, estremo: number, y0: number, y1: number, distanza: number) {
  const raggio = distanza + 3;
  let ultimo = -Infinity, distacco = false;
  for (let x = estremo - raggio; x <= estremo + raggio; x++) {
    const presenza = frazione(y0, y1, y => pixel(x, y));
    if (presenza < .16) distacco = true;
    if (presenza < .83) continue;
    if (distacco && x - ultimo >= 2 && x - ultimo <= raggio) return true;
    ultimo = x;
    distacco = false;
  }
  return false;
}

/** Verifica la U sul lato libero del foglio e ne individua l'attacco al muro. */
function affaccioSulLato(pixel: Pixel, w: number, h: number, a: number, b: number, bordo: number, delta: number, verso: number): ZonaFotoDocumento | undefined {
  const lunghezza = b - a;
  const coperto = (r: number, da = a + delta, aFine = b - delta) => frazione(da, aFine, x => pixel(x, r));
  const margine = Math.max(5, Math.floor(lunghezza * .06));
  if (a < margine || b + margine >= w) return;
  const vicino = (d: number) => bordo + verso * d;
  // Oltre il parapetto deve esserci il margine libero del foglio.
  for (let r = vicino(-delta - 3); r >= 0 && r < h; r -= verso) {
    if (coperto(r, a + margine, b - margine) > .28) return;
  }

  const max = Math.min(lunghezza * .62, h * .32);
  for (let d = Math.ceil(Math.max(h * .035, lunghezza * .07)); d < max; d++) {
    const base = vicino(d);
    if (base < 1 || base >= h - 1) break;
    if (coperto(base) < .79 || coperto(base, a - margine, a - 1) < .72 || coperto(base, b + 1, b + margine) < .72) continue;
    const y0 = Math.min(vicino(delta + 2), vicino(d - 2));
    const y1 = Math.max(vicino(delta + 2), vicino(d - 2));
    if (!fiancoDoppio(pixel, a, y0, y1, delta) || !fiancoDoppio(pixel, b, y0, y1, delta)) break;
    // La parete comune ha un secondo filo interno. Evita cornici e cartigli isolati.
    let parete = false;
    for (let s = Math.max(4, 2 * delta); s <= Math.min(d * .45, w * .06); s++) {
      const interno = base + verso * s;
      if (interno >= 0 && interno < h && coperto(interno) >= .72) { parete = true; break; }
    }
    if (!parete) break;
    let righeCariche = 0;
    for (let r = y0 + 2; r < y1; r++) {
      if (coperto(r, a + margine, b - margine) > .13) righeCariche++;
    }
    if (righeCariche > (y1 - y0) * .1) break;
    return { x: a / w, y: Math.min(base, bordo) / h, larghezza: (b + 1 - a) / w, altezza: (Math.abs(base - bordo) + 1) / h };
  }
}

function cercaParallele(pixel: Pixel, w: number, h: number): ZonaFotoDocumento[] {
  const minimo = Math.max(36, w * .14), solco = Math.max(1, Math.round(w / 780));
  const vicinanza = Math.max(4, Math.round(Math.min(w, h) / 120));
  const righe: Segmento[][] = [];
  const risultati: ZonaFotoDocumento[] = [];
  for (let y = 0; y < h && risultati.length < 8; y++) {
    const segmenti: Segmento[] = [];
    let inizio = -1, ultimo = -1;
    for (let x = 0; x <= w + solco; x++) {
      if (x < w && pixel(x, y)) {
        if (inizio < 0) inizio = x;
        ultimo = x;
      } else if (inizio >= 0 && x - ultimo > solco) {
        const lunghezza = ultimo - inizio;
        if (lunghezza >= minimo && lunghezza < w * .85) segmenti.push({ inizio, fine: ultimo });
        inizio = -1;
      }
    }
    righe.push(segmenti);
    for (const lato of segmenti) {
      for (let delta = 2; delta <= vicinanza && y >= delta; delta++) {
        const gemello = righe[y - delta].find(s => Math.abs(lato.inizio - s.inizio) <= vicinanza && Math.abs(lato.fine - s.fine) <= vicinanza);
        if (!gemello) continue;
        const a = Math.min(lato.inizio, gemello.inizio), b = Math.max(lato.fine, gemello.fine);
        const centro = Math.floor(y - delta / 2);
        if (frazione(a + delta, b - delta, x => pixel(x, centro)) > .12) continue;
        for (const verso of [-1, 1]) {
          const zona = affaccioSulLato(pixel, w, h, a, b, verso === 1 ? y - delta : y, delta, verso);
          if (zona && !risultati.some(z => Math.abs(z.x - zona.x) < .012 && Math.abs(z.y - zona.y) < .012 &&
            Math.abs(z.larghezza - zona.larghezza) < .02 && Math.abs(z.altezza - zona.altezza) < .02)) risultati.push(zona);
        }
      }
    }
  }
  return risultati;
}

/** Proposte di verifica, in coordinate normalizzate sul raster conservato dall’editor. */
export function individuaAffacciRaster(grigi: Uint8Array, w: number, h: number): VerificaLettura[] {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 100 || h < 100 || w * h > 2400 ** 2 || grigi.length !== w * h) return [];
  const pixel: Pixel = (x, y) => x >= 0 && y >= 0 && x < w && y < h && grigi[y*w + x] < 209;
  const verticali = cercaParallele((x, y) => pixel(y, x), h, w).map(z => ({ x: z.y, y: z.x, larghezza: z.altezza, altezza: z.larghezza }));
  return [...cercaParallele(pixel, w, h), ...verticali].slice(0, 8).map(z => ({
    id: "affaccio-raster-" + [z.x, z.y, z.larghezza, z.altezza].map(n => Math.round(n * 1000)).join("-"),
    tipo: "geometria",
    descrizione: "Un doppio tratto si chiude sulla facciata. Verifica se delimita un balcone o un terrazzo, il suo accesso e le sue misure.",
    zoneFoto: [z],
  }));
}

export function conVerificheAffacci(pianta: Planimetria, candidate: readonly VerificaLettura[]): Planimetria {
  if (!candidate.length) return pianta;
  const lettura = pianta.letturaDocumento ?? { avvisiIniziali: [], superficiScritteMq: {} };
  const esistenti = lettura.verifiche ?? [];
  const nuove = candidate.filter(v => !esistenti.some(e => e.id === v.id)).slice(0, Math.max(0, 500 - esistenti.length));
  if (!nuove.length) return pianta;
  return { ...pianta, letturaDocumento: { ...lettura, protocolloVerifica: 1, verifiche: [...esistenti, ...nuove] } };
}
