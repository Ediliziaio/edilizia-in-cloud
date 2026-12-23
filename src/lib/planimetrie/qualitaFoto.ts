/**
 * Controllo della foto di una pianta PRIMA di spendere il credito della lettura AI.
 * Gira nel browser, avvisa e basta: la lettura non viene mai impedita.
 */
import { ritaglioPixel, type RitaglioPianta } from "./documentoImmagine";

export type DifettoFoto = "piccola" | "sfocata" | "buia" | "storta";

/** Sotto questo lato lungo le quote scritte a mano si confondono (il foglio a L del 22/12/2026 era 576 × 1024). */
export const LATO_MINIMO_FOTO = 1100;
const LATO_ANALISI = 900;
/** Tarato su fogli a mano veri (da 1,1 in su) e sugli stessi sfocati apposta (da 0,31 in giù). */
const NITIDEZZA_MINIMA = 0.25;
const LUCE_MINIMA = 0.36;
const GRADI_MINIMI = 4;

function percentile(istogramma: Uint32Array, quota: number, totale: number) {
  let somma = 0;
  for (let i = 0; i < istogramma.length; i++) {
    somma += istogramma[i];
    if (somma >= totale * quota) return i;
  }
  return istogramma.length - 1;
}

/** Laplaciano dei tratti più netti diviso il contrasto: una pianta con poche righe non sembra sfocata. */
export function nitidezza(grigi: Uint8Array, larghezza: number, altezza: number): number {
  const luci = new Uint32Array(256);
  for (const g of grigi) luci[g]++;
  const p = (quota: number) => percentile(luci, quota, grigi.length);
  // La seconda differenza serve al CAD a fondo nero, dove il disegno è la parte chiara.
  const contrasto = Math.max(p(0.95) - p(0.01), p(0.99) - p(0.05));
  if (contrasto < 12) return 0;
  const bordi = new Uint32Array(1021);
  let punti = 0;
  for (let y = 1; y < altezza - 1; y++) for (let x = 1; x < larghezza - 1; x++) {
    const i = y * larghezza + x;
    bordi[Math.abs(4 * grigi[i] - grigi[i - 1] - grigi[i + 1] - grigi[i - larghezza] - grigi[i + larghezza])]++;
    punti++;
  }
  return percentile(bordi, 0.995, punti) / contrasto;
}

/** Di quanti gradi è girato il foglio: l'angolo a cui le righe si allineano meglio con i bordi dell'immagine. */
export function inclinazione(grigi: Uint8Array, larghezza: number, altezza: number): number {
  const xs: number[] = [], ys: number[] = [];
  for (let y = 2; y < altezza - 2; y += 2) for (let x = 2; x < larghezza - 2; x += 2) {
    const i = y * larghezza + x;
    // Il tratto è più scuro di quello che ha attorno: così un'ombra sul foglio non conta come disegno.
    const attorno = Math.min(grigi[i - 2] + grigi[i + 2], grigi[i - 2 * larghezza] + grigi[i + 2 * larghezza]) / 2;
    const oltre = Math.max(grigi[i - 2] + grigi[i + 2], grigi[i - 2 * larghezza] + grigi[i + 2 * larghezza]) / 2;
    if (oltre - grigi[i] > 18 && attorno - grigi[i] > -40) { xs.push(x - larghezza / 2); ys.push(y - altezza / 2); }
  }
  if (xs.length < 200) return 0;
  const raggio = Math.ceil(Math.hypot(larghezza, altezza) / 2) + 2;
  const punteggio = (gradi: number) => {
    const a = gradi * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    const righe = new Uint32Array(raggio), colonne = new Uint32Array(raggio);
    for (let i = 0; i < xs.length; i++) {
      righe[(ys[i] * c - xs[i] * s + raggio) >> 1]++;
      colonne[(xs[i] * c + ys[i] * s + raggio) >> 1]++;
    }
    let somma = 0;
    for (let i = 0; i < raggio; i++) somma += righe[i] ** 2 + colonne[i] ** 2;
    return somma;
  };
  let migliore = 0, massimo = 0;
  for (let g = -20; g <= 20; g++) {
    const p = punteggio(g);
    if (p > massimo) { massimo = p; migliore = g; }
  }
  return massimo > punteggio(0) * 1.12 ? migliore : 0;
}

export function difettiFoto(grigi: Uint8Array, larghezza: number, altezza: number, latoOriginale: number): DifettoFoto[] {
  const difetti: DifettoFoto[] = [];
  if (latoOriginale < LATO_MINIMO_FOTO) difetti.push("piccola");
  const luci = new Uint32Array(256);
  for (const g of grigi) luci[g]++;
  const carta = percentile(luci, 0.75, grigi.length) / 255;
  // Una schermata CAD a fondo nero non è una foto buia: ha il fondo quasi nero e uniforme.
  const cad = percentile(luci, 0.5, grigi.length) < 45 && percentile(luci, 0.6, grigi.length) - percentile(luci, 0.2, grigi.length) < 8;
  if (!cad && carta < LUCE_MINIMA) difetti.push("buia");
  if (nitidezza(grigi, larghezza, altezza) < NITIDEZZA_MINIMA) difetti.push("sfocata");
  if (!cad && Math.abs(inclinazione(grigi, larghezza, altezza)) >= GRADI_MINIMI) difetti.push("storta");
  return difetti;
}

/** Solo per le immagini: i PDF arrivano in alta risoluzione. Se il controllo non riesce, nessun avviso. */
export async function controllaFoto(file: File, ritaglio: RitaglioPianta | null): Promise<DifettoFoto[]> {
  if (!file.type.startsWith("image/") || typeof createImageBitmap === "undefined") return [];
  let immagine: ImageBitmap | null = null;
  try {
    immagine = await createImageBitmap(file);
    const zona = ritaglioPixel(immagine.width, immagine.height, ritaglio);
    const lato = Math.max(zona.width, zona.height);
    const k = Math.min(1, LATO_ANALISI / lato);
    const larghezza = Math.max(8, Math.round(zona.width * k)), altezza = Math.max(8, Math.round(zona.height * k));
    const canvas = document.createElement("canvas");
    canvas.width = larghezza; canvas.height = altezza;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return [];
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, larghezza, altezza);
    ctx.drawImage(immagine, zona.x, zona.y, zona.width, zona.height, 0, 0, larghezza, altezza);
    const { data } = ctx.getImageData(0, 0, larghezza, altezza);
    const grigi = new Uint8Array(larghezza * altezza);
    for (let i = 0; i < grigi.length; i++) grigi[i] = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
    return difettiFoto(grigi, larghezza, altezza, lato);
  } catch {
    return [];
  } finally {
    immagine?.close();
  }
}
