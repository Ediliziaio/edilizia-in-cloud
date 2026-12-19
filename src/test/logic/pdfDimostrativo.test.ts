// @vitest-environment node
import { expect, it, vi } from "vitest";
import { PDFDocument, PDFPage } from "pdf-lib";
import { pdfDimostrativo } from "@/lib/campo/pdfDimostrativo";
import { SCHEMA_COME_OGGI } from "../../../supabase/functions/_shared/moduliCantiere";

it.each([true,false])("produce un PDF leggibile con i dati di prova, verbale=%s", async verbale => {
  const spia = vi.spyOn(PDFPage.prototype, "drawText");
  try {
    const {bytes} = await pdfDimostrativo({...SCHEMA_COME_OGGI,voci:["Verifica posa"]},verbale,false,[
      {chiave:"interno", tipo:"text", valore:"Appunto privato", etichetta:"Nota interna", stampa:"interno"},
      {chiave:"pubblico", tipo:"text", valore:"Finitura opaca", etichetta:"Finitura", stampa:"cliente"},
    ], {ore:"6.5", descrizione:"Posa telai al primo piano"});
    const pdf = await PDFDocument.load(bytes);
    expect(pdf.getPageCount()).toBeGreaterThan(0);
    const testo = spia.mock.calls.map(c=>c[0]).join(" ");
    expect(testo).toMatch(/FACSIMILE/i);
    expect(testo).toContain("Finitura opaca");
    if (verbale) {
      expect(testo).toContain("Verifica posa");
      expect(testo).not.toContain("Appunto privato");
    } else {
      expect(testo).toContain("Appunto privato");
      expect(testo).toContain("Posa telai al primo piano");
      expect(testo).toContain("Collante 3 sacchi");
      expect(testo).toContain("ORE LAVORATE 6 h 30");
    }
  } finally { spia.mockRestore(); }
});
