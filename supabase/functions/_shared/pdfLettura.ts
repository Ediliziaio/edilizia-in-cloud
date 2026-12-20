/** Shared PDF reader: preserve rows/columns, inspect every page, report real coverage. */
import { bloccoAiPerUtente } from "./erroriAi.ts";

export interface PdfTextItem { str?: string; transform?: number[]; hasEOL?: boolean; width?: number }
export interface PdfPageLike {
  getTextContent(): Promise<{ items: PdfTextItem[] }>;
  getOperatorList?(): Promise<{ fnArray: number[]; argsArray?: unknown[][] }>;
  getViewport?(options: { scale: number }): { width: number; height: number };
  cleanup?(): void;
}
export interface PdfDocumentLike {
  numPages: number;
  getPage(page: number): Promise<PdfPageLike>;
  destroy?(): Promise<void>;
}
export interface PdfReadPage {
  page: number; text: string; method: "native" | "ocr" | "blank" | "unreadable"; warning?: string;
  /** Poco testo e molto disegno: il testo c'è, ma la pagina va guardata sull'originale. */
  daGuardare?: true;
  /** Pezzi di testo con la posizione (solo pagine native): servono a chi legge le colonne, come il computo PriMus. */
  positioned?: PdfPositionedItem[];
}
export interface PdfPositionedItem { x: number; right?: number; y: number; text: string }

/** Pezzi di testo con x, y e bordo destro: le colonne di una tabella si riconoscono dalla posizione. */
export function pdfPositionedItems(items: PdfTextItem[]): PdfPositionedItem[] {
  const out: PdfPositionedItem[] = [];
  for (const item of items) {
    const text = typeof item.str === "string" ? item.str.replace(/[\t\r\n]+/g, " ") : "";
    const x = item.transform?.[4]; const y = item.transform?.[5];
    if (!text.trim() || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push({ x: x!, y: y!, text, right: Number.isFinite(item.width) ? x! + item.width! : undefined });
  }
  return out;
}

/** Ignore small logos, but detect a scanned table even with a long native header. */
export function hasLargePdfImage(operators: { fnArray: number[]; argsArray?: unknown[][] }, options: {
  imageOps: number[]; transformOp?: number; saveOp?: number; restoreOp?: number;
}, viewport?: { width: number; height: number }): boolean {
  let matrix = [1, 0, 0, 1, 0, 0]; const stack: number[][] = []; let imageArea = 0;
  for (let i = 0; i < operators.fnArray.length; i++) {
    const op = operators.fnArray[i];
    if (op === options.saveOp) stack.push([...matrix]);
    else if (op === options.restoreOp) matrix = stack.pop() ?? [1, 0, 0, 1, 0, 0];
    else if (op === options.transformOp) {
      const raw = operators.argsArray?.[i];
      if (!raw || raw.length < 6 || raw.some(x => typeof x !== "number" || !Number.isFinite(x))) continue;
      const [a, b, c, d, e, f] = raw as number[], [x, y, z, w, u, v] = matrix;
      matrix = [x*a+z*b, y*a+w*b, x*c+z*d, y*c+w*d, x*e+z*f+u, y*e+w*f+v];
    } else if (options.imageOps.includes(op)) {
      if (!viewport || !operators.argsArray || options.transformOp === undefined) return true;
      const area = Math.abs(matrix[0]*matrix[3]-matrix[1]*matrix[2]);
      imageArea += area;
      // Tiled scans may contain many smaller images rather than one full-page image.
      if (imageArea / Math.max(1, viewport.width * viewport.height) >= 0.05) return true;
    }
  }
  return false;
}

export interface PdfPathOps { disegna: number; muovi: number; linea: number; curva: number; curva2: number; curva3: number; rettangolo: number }

const caratteriUtili = (testo: string) => testo.match(/[\p{L}\p{N}]/gu)?.length ?? 0;

/**
 * Tavola in disegno vettoriale (CAD) con poco testo leggibile. Contano linee oblique e curve:
 * griglie, bordi e sfondi delle tabelle sono solo tratti dritti e non bastano.
 * Soglie tarate il 18/12/2026: sul PSC di prova da 52 pagine segna solo la tavola; su 268 pagine vere con testo
 * ne segna 4, tutte disegni.
 */
export function paginaConDisegno(operators: { fnArray: number[]; argsArray?: unknown[][] }, ops: PdfPathOps, testo: string): boolean {
  const caratteri = caratteriUtili(testo);
  if (caratteri >= 800) return false;
  let tratti = 0, nonDritti = 0;
  for (let i = 0; i < operators.fnArray.length; i++) {
    if (operators.fnArray[i] !== ops.disegna) continue;
    const [passi, punti] = (operators.argsArray?.[i] ?? []) as [unknown, unknown];
    if (!Array.isArray(passi) || !Array.isArray(punti)) continue;
    tratti += passi.length;
    let k = 0, x = 0, y = 0;
    for (const passo of passi) {
      if (passo === ops.muovi) { x = punti[k]; y = punti[k + 1]; k += 2; }
      else if (passo === ops.linea) {
        if (Math.abs(punti[k] - x) > 0.5 && Math.abs(punti[k + 1] - y) > 0.5) nonDritti++;
        x = punti[k]; y = punti[k + 1]; k += 2;
      } else if (passo === ops.curva) { nonDritti++; x = punti[k + 4]; y = punti[k + 5]; k += 6; }
      else if (passo === ops.curva2 || passo === ops.curva3) { nonDritti++; x = punti[k + 2]; y = punti[k + 3]; k += 4; }
      else if (passo === ops.rettangolo) k += 4;
    }
  }
  // Con il solo cartiglio basta un disegno semplice; con più testo serve un disegno fitto.
  return caratteri < 200 ? tratti >= 60 && nonDritti >= 20 : tratti >= 600 && nonDritti >= 100;
}

/** Una scansione da cui l'OCR ricava solo un'intestazione: il resto della pagina non è testo. */
const OCR_SOLO_INTESTAZIONE = 150;

export function pdfTextByLines(items: PdfTextItem[]): string {
  const lines: Array<{ y: number | null; cells: Array<{ x: number; text: string }> }> = [];
  let forceLine = false;
  for (const item of items) {
    const text = typeof item.str === "string" ? item.str.replace(/[\t\r\n]+/g, " ").trim() : "";
    if (!text) { if (item.hasEOL) forceLine = true; continue; }
    const y = Number.isFinite(item.transform?.[5]) ? item.transform![5] : null;
    const x = Number.isFinite(item.transform?.[4]) ? item.transform![4] : 0;
    let line = !forceLine ? lines.at(-1) : undefined;
    if (!line || (y !== null && line.y !== null && Math.abs(y - line.y) > 2)) {
      line = { y, cells: [] }; lines.push(line);
    }
    line.cells.push({ x, text }); forceLine = item.hasEOL === true;
  }
  // Tabs retain cell boundaries; newline preserves rows and chapter headings.
  return lines.map(line => line.cells.sort((a, b) => a.x - b.x).map(c => c.text).join("\t")).join("\n").trim();
}

// Alcuni font incorporati restituiscono codici di controllo al posto dei caratteri visibili.
export function testoPdfCorrotto(testo: string): boolean {
  for (let i = 0; i < testo.length; i++) {
    const codice = testo.charCodeAt(i);
    if ((codice < 32 && codice !== 9 && codice !== 10 && codice !== 13) ||
      (codice >= 127 && codice <= 159)) return true;
  }
  return false;
}

export function pdfCoverage(pages: PdfReadPage[], total: number, truncated = false) {
  const unread = pages.filter(p => p.method === "unreadable").map(p => p.page);
  const inspected = new Set(pages.map(p => p.page));
  for (let page = 1; page <= total; page++) if (!inspected.has(page)) unread.push(page);
  return {
    pages_total: total, pages_inspected: inspected.size,
    pages_native: pages.filter(p => p.method === "native").map(p => p.page),
    pages_ocr: pages.filter(p => p.method === "ocr").map(p => p.page),
    pages_blank: pages.filter(p => p.method === "blank").map(p => p.page),
    pages_unreadable: unread.sort((a, b) => a - b),
    text_truncated: truncated,
    complete: total > 0 && unread.length === 0 && !truncated,
  };
}

export async function readPdfPages(pdf: PdfDocumentLike, options: {
  maxChars: number;
  imageOps: number[];
  transformOp?: number;
  saveOp?: number;
  restoreOp?: number;
  /** Se presente, le pagine con poco testo e molto disegno escono con `daGuardare`. */
  pathOps?: PdfPathOps;
  maxOcrPages?: number;
  maxPages?: number;
  pagineOcr?: number[];
  pagineSelezionate?: number[];
  interrompiSuErrore?: (errore: unknown) => boolean;
  keepPositions?: boolean;
  deadlineMs?: number;
  ocrPage?: (page: number) => Promise<{ text: string; finishReason?: string }>;
}) {
  const pages: PdfReadPage[] = [];
  const maxChars = Math.max(1, Math.min(1_000_000, Math.floor(options.maxChars)));
  const deadline = Date.now() + (options.deadlineMs ?? 90_000);
  let ocrCalls = 0;
  const prioritarie = new Set(options.pagineOcr?.filter(n => Number.isSafeInteger(n) && n > 0 && n <= pdf.numPages));
  const numeri = options.pagineSelezionate
    ? [...new Set(options.pagineSelezionate.filter(n => Number.isSafeInteger(n) && n > 0 && n <= pdf.numPages))]
    : [...new Set([...prioritarie, ...Array.from({ length: Math.min(pdf.numPages, options.maxPages ?? 250) }, (_, i) => i + 1)])];
  for (const number of numeri) {
    if (Date.now() >= deadline) break;
    let page: PdfPageLike | undefined;
    try {
      page = await pdf.getPage(number);
      const content = await page.getTextContent();
      const text = pdfTextByLines(content.items);
      const corrotto = testoPdfCorrotto(text);
      // A short header on top of a scanned table must not bypass OCR.
      const operators = page.getOperatorList ? await page.getOperatorList() : null;
      const image = operators ? hasLargePdfImage(operators, options, page.getViewport?.({ scale: 1 })) : false;
      if (text && !image && !corrotto) pages.push({ page: number, text, method: "native", positioned: options.keepPositions ? pdfPositionedItems(content.items) : undefined,
        ...(options.pathOps && operators && paginaConDisegno(operators, options.pathOps, text) ? { daGuardare: true as const } : {}) });
      else if (!text && operators?.fnArray.length === 0) pages.push({ page: number, text: "", method: "blank" });
      else if (options.ocrPage && (!options.pagineOcr || prioritarie.has(number)) && ocrCalls < (options.maxOcrPages ?? 8)) {
        ocrCalls++;
        const result = await options.ocrPage(number);
        if (!result.text.trim() || result.finishReason !== "stop") {
          pages.push({ page: number, text: result.text.trim(), method: "unreadable", warning: "OCR vuoto, interrotto o completezza non confermata." });
        } else pages.push({ page: number, text: result.text.trim(), method: "ocr",
          ...(options.pathOps && caratteriUtili(result.text) < OCR_SOLO_INTESTAZIONE ? { daGuardare: true as const } : {}) });
      } else pages.push({ page: number, text: corrotto ? "" : text, method: "unreadable", warning: "Pagina da leggere con OCR." });
    } catch (error) {
      // Carta mancante, abbonamento sospeso o scaduto, credito finito (11/11/2026): non è
      // la pagina, e vale per tutte le pagine. Si rilancia, così chi legge dice il motivo
      // vero invece di «pagina non letta» o «verifica il file».
      if (bloccoAiPerUtente(error)) throw error;
      if (options.interrompiSuErrore?.(error)) break;
      pages.push({ page: number, text: "", method: "unreadable", warning: "Lettura della pagina non riuscita." });
    } finally { try { page?.cleanup?.(); } catch { /* Cleanup does not change page coverage. */ } }
  }
  pages.sort((a, b) => a.page - b.page);
  const full = pages.map(p => `--- Pagina ${p.page} (${p.method}) ---\n${p.text}${p.warning ? `\n[${p.warning}]` : ""}`).join("\n\n");
  const truncated = full.length > maxChars;
  return { text: full.slice(0, maxChars), pages, coverage: pdfCoverage(pages, pdf.numPages, truncated) };
}

export function splitPdfTextAtRows(text: string, limit = 28_000): string[] {
  if (!Number.isInteger(limit) || limit < 100) throw new Error("Limite blocco non valido");
  const chunks: string[] = []; let current = ""; let lastPage = "";
  for (const line of text.split("\n")) {
    const isMarker = /^--- Pagina \d+/.test(line);
    if (line.length > limit) throw new Error("Una riga supera il limite: suddividi il documento senza tagliare una voce.");
    if (current.length + line.length + 1 > limit) {
      if (current) chunks.push(current);
      current = lastPage && !isMarker ? lastPage : "";
      if (current.length + line.length + 1 > limit) throw new Error("Riga troppo lunga per conservare anche la pagina originale: suddividi il documento.");
    }
    current += (current ? "\n" : "") + line;
    if (isMarker) lastPage = line;
  }
  if (current) chunks.push(current);
  return chunks;
}
