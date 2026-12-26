import { Workbook } from "exceljs";
import { righeExport } from "./analisiPrevisione";
import { impattiMargine } from "./controlliProspetto";
import type { TrattenutaConto } from "./ritenutaCommessa";
import type { PrevisioneAFinire } from "./previsioneAFinire";

export function libroPrevisione(p: PrevisioneAFinire, note: string[], trattenuta?: TrattenutaConto | null) {
  const libro = new Workbook();
  const crea = (nome: string, righe: (string | number | null)[][]) => {
    const foglio = libro.addWorksheet(nome, {
      views: [{ state: "frozen", xSplit: 1, ySplit: 1 }],
      pageSetup: {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: "1:1",
      },
    });
    foglio.addRows(righe);
    foglio.columns.forEach((c, i) => {
      c.width = i ? 23 : 46;
      if (i) c.numFmt = "#,##0.00;[Red](#,##0.00);0.00";
    });
    foglio.eachRow((row, n) => {
      const forte =
        n === 1 ||
        ["Costi diretti", "Margine diretto", "Margine dopo struttura", "Margine dopo trattenuta"].includes(
          String(row.getCell(1).value).split(" · ")[0],
        );
      row.height = n === 1 ? 26 : 21;
      row.eachCell({ includeEmpty: true }, (cell) => {
        cell.font = {
          bold: forte,
          color: { argb: n === 1 ? "FFFFFFFF" : "FF183452" },
        };
        cell.fill = {
          type: "pattern",
          pattern: "solid",
          fgColor: {
            argb:
              n === 1
                ? "FF203B59"
                : forte
                  ? "FFDAEAF8"
                  : n % 2
                    ? "FFF5F8FC"
                    : "FFFFFFFF",
          },
        };
        cell.alignment = {
          vertical: "middle",
          horizontal: Number(cell.col) === 1 ? "left" : "right",
          indent: 1,
        };
      });
    });
    return foglio;
  };
  const foglio = crea("Fine lavori", righeExport(p, true, trattenuta));
  foglio.addRow([]);
  for (const nota of note) {
    const r = foglio.addRow([nota]);
    foglio.mergeCells(r.number, 1, r.number, 6);
    r.alignment = { wrapText: true };
    r.height = 28;
  }
  const impatti = impattiMargine(p, "consuntivo");
  if (impatti.length)
    crea("Analisi margine", [
      ["Voce rispetto al budget complessivo", "Impatto ad oggi (€)"],
      ...impatti.map((r) => [r.label, r.cent / 100]),
    ]);
  return libro;
}
