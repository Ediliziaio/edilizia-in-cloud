import assert from "node:assert/strict";
import { PDFDocument as Original, StandardFonts as OriginalFonts, rgb as originalRgb } from "npm:pdf-lib@1.17.1";
import { PDFDocument as Compact, StandardFonts as CompactFonts, rgb as compactRgb } from "../../../supabase/functions/_shared/vendor/pdf/pdfLib.mjs";
import { extractPdfWithCoverage } from "../../../supabase/functions/_shared/pdfExtraction.ts";

Deno.test("Compact pdf-lib produces identical bytes and preserves extraction on a synthetic invoice", async () => {
  const makeOriginal = async () => {
    const doc = await Original.create();
    doc.setCreationDate(new Date("2026-01-02T03:04:05Z"));
    doc.setModificationDate(new Date("2026-01-02T03:04:05Z"));
    doc.setTitle("Synthetic invoice: no company data");
    const font = await doc.embedFont(OriginalFonts.Helvetica);
    doc.addPage([595, 842]).drawText("TEST 30/60 giorni - imponibile 100,00 - IVA 22,00 - totale 122,00", {x: 30,y: 800,size: 11,font,color: originalRgb(0,0,0)});
    return doc.save();
  };
  const makeCompact = async () => {
    const doc = await Compact.create();
    doc.setCreationDate(new Date("2026-01-02T03:04:05Z"));
    doc.setModificationDate(new Date("2026-01-02T03:04:05Z"));
    doc.setTitle("Synthetic invoice: no company data");
    const font = await doc.embedFont(CompactFonts.Helvetica);
    doc.addPage([595, 842]).drawText("TEST 30/60 giorni - imponibile 100,00 - IVA 22,00 - totale 122,00", {x: 30,y: 800,size: 11,font,color: compactRgb(0,0,0)});
    return doc.save();
  };
  const original = await makeOriginal();
  const compact = await makeCompact();
  assert.deepEqual(compact, original);
  const text = await extractPdfWithCoverage(compact.buffer as ArrayBuffer, {maxChars: 10000, ocrPage: () => { throw Error("Synthetic native PDF must not require OCR"); }});
  assert.match(JSON.stringify(text), /122,00/);
  assert.equal((await Compact.load(compact)).getPageCount(), 1);
});
