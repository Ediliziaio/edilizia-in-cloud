import { Workbook } from "exceljs";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { expect, it } from "vitest";
import { creaHrPdf, creaHrXlsx, type HrExportPackage } from "@/lib/personale/hrExportDocuments";

function pacchetto(): HrExportPackage {
  return {
    companyName: "Impresa Prova Srl", month: "2026-09", state: "Chiuso", revision: 3,
    recipient: "Consulente del lavoro", generatedAt: "01/10/2026 09:00", notes: ["@nota", "Fonte verificata in ufficio"],
    tables: [
      { name: "Riepilogo", title: "Riepilogo del mese", columns: [
        { key: "id", label: "Identificativo tecnico", hidden: true }, { key: "nome", label: "Persona", width: 28 },
        { key: "ore", label: "Ore HR", type: "number", sumIf: { sourceTable: "Giornate d'ufficio", sourceMatchKey: "id", sourceValueKey: "ore", matchKey: "id" } },
      ], rows: [{ id: "chiave-interna", nome: "Anna", ore: 8.5 }, { id: "altro", nome: "Bruno", ore: null }, { id: "zero", nome: "Carla", ore: 0 }], totalKeys: ["ore"] },
      { name: "Giornate d'ufficio", title: "Giornate del periodo", columns: [
        { key: "id", label: "Identificativo tecnico", hidden: true }, { key: "giorno", label: "Giorno", type: "date" },
        { key: "ore", label: "Ore", type: "number" }, { key: "nota", label: "Nota", width: 24 },
      ], rows: [{ id: "chiave-interna", giorno: "2026-09-10", ore: 3.25, nota: "=HYPERLINK(1)" },
        { id: "chiave-interna", giorno: "2026-09-11", ore: 5.25, nota: "Fine giornata" }], totalKeys: ["ore"] },
    ],
  };
}

it("scrive e rilegge XLSX con date, filtri, formule protette, risultati numerici e valori mancanti", async () => {
  const wb = new Workbook();
  await wb.xlsx.load(await creaHrXlsx(pacchetto()));
  expect(wb.worksheets.map(s => s.name)).toEqual(["Informazioni", "Riepilogo", "Giornate d'ufficio"]);
  expect(wb.worksheets[0].getCell("B8").value).toBe("'@nota");
  const [, riepilogo, detail] = wb.worksheets;
  expect(riepilogo.views[0]).toMatchObject({ state: "frozen", ySplit: 2 });
  expect(riepilogo.autoFilter).toBe("A2:C5");
  expect(riepilogo.getColumn(1).hidden).toBe(true);
  expect(riepilogo.getCell("A3").value).toBe("chiave-interna");
  expect(riepilogo.getCell("C3").formula).toContain("SUMIF('Giornate d''ufficio'!$A$3:$A$4,");
  expect(riepilogo.getCell("C3").formula).toContain("'Giornate d''ufficio'!$C$3:$C$4)");
  expect(riepilogo.getCell("C3").result).toBe(8.5);
  // «8,5» intero e «8» senza virgola finale.
  expect(riepilogo.getCell("C3").numFmt).toBe("#,##0.0#####");
  expect(riepilogo.getCell("C5").numFmt).toBe("#,##0");
  expect(riepilogo.getCell("C4").value).toBeNull();
  expect(riepilogo.getCell("C5").result).toBe(0);
  expect(riepilogo.getCell("C6").value).toBeNull();
  expect(detail.getCell("B3").value).toEqual(new Date("2026-09-10T00:00:00Z"));
  expect(detail.getCell("C3").value).toBe(3.25);
  expect(detail.getCell("D3").value).toBe("'=HYPERLINK(1)");
  expect(detail.getCell("C5").value).toEqual({ formula: "SUM(C3:C4)", result: 8.5 });
});

it("mantiene distinti i nomi foglio dopo normalizzazione e i riferimenti alle sorgenti vuote", async () => {
  const p = pacchetto();
  p.tables[1].name = "Registro/Sede";
  p.tables[0].columns[2].sumIf!.sourceTable = p.tables[1].name;
  p.tables[1].rows = [];
  p.tables[0].rows[0].ore = 0;
  p.tables.push({ name: "Registro:Sede", title: "Seconda sede", columns: [{ key: "id", label: "ID" }], rows: [] });
  const wb = new Workbook();
  await wb.xlsx.load(await creaHrXlsx(p));
  expect(wb.worksheets.map(s => s.name)).toEqual(["Informazioni", "Riepilogo", "Registro Sede", "Registro Sede (2)"]);
  expect(wb.worksheets[1].getCell("C3").formula).toContain("'Registro Sede'!$A$3:$A$3");
  expect(wb.worksheets[2].rowCount).toBe(2);
});

it("produce PDF A4 orizzontale leggibile, con intestazioni ripetute e tutti i campi visibili anche in tabelle ampie", async () => {
  const p = pacchetto();
  const dettaglio = p.tables[1];
  const extra = Array.from({ length: 10 }, (_, n) => ({ key: `e${n}`, label: `Campo ${n}`, width: 26 }));
  dettaglio.columns.push(...extra);
  dettaglio.rows = Array.from({ length: 52 }, (_, n) => ({ id: "chiave-interna", giorno: "2026-09-10", ore: 1.5,
    nota: `Registrazione ${n + 1}`, ...Object.fromEntries(extra.map(c => [c.key, `${c.key}r${n + 1}`])) }));
  const identificazioneLunga = "CognomeComposto".repeat(9);
  dettaglio.rows[51].nota = identificazioneLunga;
  const bytes = await creaHrPdf(p);
  expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
  const pdf = await getDocument({ data: new Uint8Array(bytes), useSystemFonts: true }).promise;
  try {
    expect(pdf.numPages).toBeGreaterThan(2);
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      expect(width).toBeCloseTo(841.89, 0);
      expect(height).toBeCloseTo(595.28, 0);
      const items = (await page.getTextContent()).items.filter(item => "str" in item);
      expect(items.every(item => item.transform[4] + item.width <= width + 1)).toBe(true);
      const text = items.map(item => item.str).join(" ");
      expect(text).toContain(`Pagina ${n} di ${pdf.numPages}`);
      if (n > 1) { expect(text).toContain("Giorno"); expect(text).toContain("Riga"); }
      pages.push(text);
    }
    const text = pages.join(" ");
    for (const s of ["Impresa Prova Srl", "2026-09", "Chiuso", "Consulente del lavoro", "Fonte verificata in ufficio", "e9r52", "78"]) expect(text).toContain(s);
    expect(text.replace(/\s/g, "")).toContain(identificazioneLunga);
    expect(text).not.toContain("chiave-interna");
    expect(text).not.toContain("Identificativo tecnico");
  } finally { await pdf.cleanup(); }
}, 30_000);

it("mantiene ogni registrazione multilinea sulla stessa pagina PDF", async () => {
  const p = pacchetto();
  p.tables = [{ name: "Registro", title: "Registro completo", columns: [{ key: "nota", label: "Registrazione" }],
    rows: Array.from({ length: 60 }, (_, i) => ({ nota: `INIZIO${i} \nPrima riga di dettaglio\nSeconda riga di dettaglio\nFINE${i}` })) }];
  const pdf = await getDocument({ data: new Uint8Array(await creaHrPdf(p)), useSystemFonts: true }).promise;
  try {
    const pagine: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      const items = (await page.getTextContent()).items.filter(item => "str" in item);
      pagine.push(items.map(item => item.str).join(" "));
    }
    expect(pagine.length).toBeGreaterThan(1);
    for (let i = 0; i < 60; i++) {
      expect(pagine.filter(t => new RegExp(`INIZIO${i}(?!\\d)`).test(t))).toHaveLength(1);
      const pagina = pagine.find(t => new RegExp(`INIZIO${i}(?!\\d)`).test(t));
      expect(pagina).toMatch(new RegExp(`FINE${i}(?!\\d)`));
    }
  } finally { await pdf.cleanup(); }
}, 30_000);
