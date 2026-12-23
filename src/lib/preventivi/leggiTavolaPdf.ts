import { caricaPdfJsBrowser } from "@/lib/pdfjsBrowser";
import { PLAN_MAX_BYTES } from "./planReading";
import { eTavolaTecnica, leggiTavola, servePagina, type FormaTavola, type RasterTavola, type TavolaTecnica, type TestoTavola } from "./tavoleTecniche";

/**
 * Legge nel browser testi, forme colorate e (solo per i controsoffitti) l'immagine delle pagine PDF.
 * Niente AI e niente invii: il file non lascia il dispositivo (23/12/2026).
 */
const PAGINE_MAX = 8, OPERATORI_MAX = 3_000_000, FORME_MAX = 400_000, PIXEL_MAX = 12_000_000;
type NomeOps = "save" | "restore" | "transform" | "setGState" | "setFillRGBColor" | "setFillColorN" | "constructPath" | "fill" | "eoFill" | "fillStroke" | "eoFillStroke" | "closeFillStroke" | "closeEOFillStroke" | "paintFormXObjectBegin" | "paintFormXObjectEnd";
export type OperatoriPdf = { fnArray: number[]; argsArray: unknown[]; OPS: Partial<Record<NomeOps, number>> & Record<string, number | undefined> };
type Matrice = [number, number, number, number, number, number];
const per = (a: Matrice, b: ArrayLike<number>): Matrice => [a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1], a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3], a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5]];
/** Il colore che si vede: la trasparenza si mescola col foglio bianco. */
const visibile = (colore: string, opacita: number) => `#${[1, 3, 5].map(i => Math.round(parseInt(colore.slice(i, i + 2), 16) * opacita + 255 * (1 - opacita)).toString(16).padStart(2, "0")).join("")}`;

/** I soli riempimenti, un rettangolo d'ingombro per ogni figura. Le linee non servono a misurare. */
export function formeDaOperatori(lista: Pick<OperatoriPdf, "fnArray" | "argsArray">, OPS: OperatoriPdf["OPS"], vista: ArrayLike<number>): FormaTavola[] {
  type Stato = { m: Matrice; colore: string | null; opacita: number };
  let s: Stato = { m: [vista[0], vista[1], vista[2], vista[3], vista[4], vista[5]], colore: "#000000", opacita: 1 };
  const pila: Stato[] = [], forme: FormaTavola[] = [];
  const riempie = new Set([OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].filter(n => n !== undefined));
  const n = Math.min(lista.fnArray.length, OPERATORI_MAX);
  for (let i = 0; i < n && forme.length < FORME_MAX; i++) {
    const f = lista.fnArray[i], a = (lista.argsArray[i] ?? []) as unknown[];
    if (f === OPS.save) pila.push({ ...s });
    else if (f === OPS.restore) s = pila.pop() ?? s;
    else if (f === OPS.transform) s.m = per(s.m, a as number[]);
    else if (f === OPS.setFillRGBColor) s.colore = typeof a[0] === "string" && /^#[\da-f]{6}$/i.test(a[0]) ? a[0].toLowerCase() : null;
    else if (f === OPS.setFillColorN) s.colore = null;
    else if (f === OPS.setGState) { for (const [k, v] of (Array.isArray(a[0]) ? a[0] : []) as Array<[string, unknown]>) if (k === "ca" && typeof v === "number") s.opacita = Math.min(1, Math.max(0, v)); }
    else if (f === OPS.paintFormXObjectBegin) { pila.push({ ...s }); if (a[0]) s.m = per(s.m, a[0] as number[]); }
    else if (f === OPS.paintFormXObjectEnd) s = pila.pop() ?? s;
    else if (f === OPS.constructPath && riempie.has(a[0] as number) && s.colore && s.opacita > .05) {
      const d = (a[1] as ArrayLike<number>[] | undefined)?.[0]; if (!d || typeof d.length !== "number") continue;
      const colore = visibile(s.colore, s.opacita), m = s.m; let punti: number[] = [];
      const chiudi = () => {
        if (punti.length >= 6) {
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, doppia = 0;
          for (let p = 0; p < punti.length; p += 2) {
            const x = punti[p], y = punti[p + 1], q = (p + 2) % punti.length;
            x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); doppia += x * punti[q + 1] - punti[q] * y;
          }
          if (Number.isFinite(x0 + y0 + x1 + y1)) forme.push({ colore, x0, y0, x1, y1, area: Math.abs(doppia) / 2 });
        }
        punti = [];
      };
      const punto = (x: number, y: number) => punti.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
      // Codici dei tracciati di pdf.js: 0 sposta, 1 linea, 2 curva cubica, 3 quadratica, 4 chiude.
      for (let k = 0; k < d.length;) { const c = d[k++]; if (c === 0) { chiudi(); punto(d[k], d[k + 1]); k += 2; } else if (c === 1) { punto(d[k], d[k + 1]); k += 2; } else if (c === 2) { punto(d[k + 4], d[k + 5]); k += 6; } else if (c === 3) { punto(d[k + 2], d[k + 3]); k += 4; } else if (c !== 4) break; }
      chiudi();
    }
  }
  return forme;
}
export function testiDaPagina(items: readonly unknown[], vista: ArrayLike<number>): TestoTavola[] {
  const m: Matrice = [vista[0], vista[1], vista[2], vista[3], vista[4], vista[5]];
  return items.flatMap((v): TestoTavola[] => {
    const i = v as { str?: string; transform?: number[]; width?: number; height?: number };
    if (!i.str?.trim() || !i.transform) return [];
    const p = per(m, i.transform), h = Math.abs(i.height ?? 0) || Math.hypot(p[2], p[3]);
    return h > 0 && Number.isFinite(p[4] + p[5]) ? [{ t: i.str.trim().slice(0, 500), x: p[4], y: p[5], w: Math.abs(i.width ?? 0), h }] : [];
  }).slice(0, 20_000);
}

/** Le tavole tecniche del PDF, una per pagina; elenco vuoto se è una pianta normale (e si legge come prima). */
export async function leggiTavolePdf(file: Blob, chi: { id: string; name: string }, signal: AbortSignal): Promise<TavolaTecnica[]> {
  signal.throwIfAborted();
  if (!file.size || file.size > PLAN_MAX_BYTES) return [];
  const pdfjs = await caricaPdfJsBrowser(); signal.throwIfAborted();
  const lavoro = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), disableAutoFetch: true });
  const ferma = () => { void lavoro.destroy(); }; signal.addEventListener("abort", ferma, { once: true });
  try {
    const documento = await lavoro.promise, tavole: TavolaTecnica[] = [];
    for (let n = 1; n <= Math.min(documento.numPages, PAGINE_MAX); n++) {
      signal.throwIfAborted();
      const pagina = await documento.getPage(n), vista = pagina.getViewport({ scale: 1 });
      const testi = testiDaPagina((await pagina.getTextContent()).items, vista.transform);
      if (!eTavolaTecnica(testi)) { pagina.cleanup(); continue; }
      const forme = formeDaOperatori(await pagina.getOperatorList(), pdfjs.OPS as OperatoriPdf["OPS"], vista.transform); signal.throwIfAborted();
      let raster: RasterTavola | null = null;
      if (servePagina(testi, forme)) {
        const scala = Math.min(1, Math.sqrt(PIXEL_MAX / (vista.width * vista.height))), v = pagina.getViewport({ scale: scala });
        const tela = document.createElement("canvas"); tela.width = Math.max(1, Math.round(v.width)); tela.height = Math.max(1, Math.round(v.height));
        const ctx = tela.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          // «print»: il disegno non aspetta che la scheda sia in primo piano.
          await pagina.render({ canvas: tela, canvasContext: ctx, viewport: v, intent: "print", background: "#ffffff" }).promise; signal.throwIfAborted();
          raster = { larghezza: tela.width, altezza: tela.height, passo: 1 / scala, dati: ctx.getImageData(0, 0, tela.width, tela.height).data };
        }
        tela.width = tela.height = 0;
      }
      const tavola = leggiTavola({ ...chi, size: file.size, page: n, larghezza: vista.width, altezza: vista.height, testi, forme, raster });
      if (tavola) tavole.push(tavola);
      pagina.cleanup();
    }
    return tavole;
  } finally { signal.removeEventListener("abort", ferma); await lavoro.destroy(); }
}
