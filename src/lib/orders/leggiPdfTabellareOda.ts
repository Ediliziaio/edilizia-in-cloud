import { pdfTextByLines, hasLargePdfImage, type PdfTextItem } from "../../../supabase/functions/_shared/pdfLettura";
import { caricaPdfJsBrowser } from "@/lib/pdfjsBrowser";
import { numeroListino } from "@/lib/subappaltatori/importaListinoDitta";
import { ordineDaTabellaOda } from "./importaTabellaOda";
import type { OrdineFornitoreLetto } from "./letturaOdaDocumento";

/** Contratto intenzionalmente stretto: ogni cella è un blocco testuale e ogni
 * pagina ripete l'intestazione. Nessun recupero per posizione di numeri ambigui. */
export function ordineDaPagineTabellariOda(pages: string[]): OrdineFornitoreLetto | null {
  const table: string[][] = [];
  const totals = new Map<string, number>();
  for (const page of pages) {
    const rows = page.split("\n").map(line => line.split("\t").map(x => x.trim()));
    const index = rows.findIndex(row => row.some(x => /^descrizione$/i.test(x)) && row.some(x => /^(quantita|quantità|qty)$/i.test(x)) && row.some(x => /^prezzo( unitario| netto)?$/i.test(x)) && row.some(x => /^(iva|aliquota iva)$/i.test(x)));
    if (index < 0) return null;
    const header = rows[index];
    if (table.length && header.join("|").toLowerCase() !== table[0].join("|").toLowerCase()) return null;
    if (!table.length) table.push(header);
    for (const row of rows.slice(index + 1)) {
      if (row.every(x => !x) || /^pagina \d+/i.test(row[0])) continue;
      if (/^(totale( documento| ordine| iva)?|imponibile|iva)$/i.test(row[0])) {
        const amounts = row.slice(1).filter(x => x).map(numeroListino);
        if (amounts.length !== 1 || amounts[0] === null) return null;
        const label = /imponibile/i.test(row[0]) ? "imponibile" : /iva/i.test(row[0]) ? "iva" : "totale";
        if (totals.has(label) && totals.get(label) !== amounts[0]) return null;
        totals.set(label, amounts[0]); continue;
      }
      if (row.length !== header.length || row.some(x => !x)) return null;
      table.push(row);
    }
  }
  if (table.length < 2) return null;
  const result = ordineDaTabellaOda(table);
  if (result.avvisi.length) return null;
  result.imponibile = totals.get("imponibile") ?? null; result.iva = totals.get("iva") ?? null; result.totale = totals.get("totale") ?? null;
  result.avvisi.push("Tabella letta senza AI. Verifica intestazione, fornitore e riepilogo sul documento originale.");
  return result;
}
export async function leggiPdfTabellareOda(file: File, signal: AbortSignal): Promise<OrdineFornitoreLetto | null> {
  const lib = await caricaPdfJsBrowser();
  if (signal.aborted) throw signal.reason;
  const loading = lib.getDocument({ data: await file.arrayBuffer() });
  const abort = () => { void loading.destroy(); };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const doc = await loading.promise;
    if (doc.numPages > 50) return null;
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      if (signal.aborted) throw signal.reason;
      const page = await doc.getPage(n);
      try {
        const operators = await page.getOperatorList();
        if (hasLargePdfImage(operators, { imageOps: [lib.OPS.paintImageXObject, lib.OPS.paintInlineImageXObject, lib.OPS.paintImageMaskXObject], transformOp: lib.OPS.transform, saveOp: lib.OPS.save, restoreOp: lib.OPS.restore }, page.getViewport({ scale: 1 }))) return null;
        pages.push(pdfTextByLines((await page.getTextContent()).items as PdfTextItem[]));
      } finally { page.cleanup(); }
    }
    return ordineDaPagineTabellariOda(pages);
  } finally { signal.removeEventListener("abort", abort); await loading.destroy(); }
}
