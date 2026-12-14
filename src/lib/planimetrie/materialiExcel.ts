import {
  FASI_FABBISOGNO,
  type RigaFabbisogno,
} from "../../../shared/planimetrie/fabbisogno";

/** Solo quantità. Nessun prezzo di acquisto o margine nella distinta. */
export async function materialiExcel(righe: RigaFabbisogno[], ambito: string) {
  if (!righe.length) throw new Error("Nessun materiale da esportare.");
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  libro.creator = "Edilizia in Cloud";
  const fasi = new Map(FASI_FABBISOGNO.map((f) => [f.id, f.nome]));
  const ordinate = FASI_FABBISOGNO.flatMap((f) =>
    righe.filter((r) => r.fase === f.id),
  );
  function foglio(
    nome: string,
    intestazione: string[],
    larghezze: number[],
    dati: (string | number)[][],
  ) {
    const ws = libro.addWorksheet(nome, {
      views: [{ state: "frozen", ySplit: 3 }],
      pageSetup: {
        orientation: "landscape",
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
        printTitlesRow: "1:3",
      },
    });
    larghezze.forEach((v, i) => {
      ws.getColumn(i + 1).width = v;
    });
    for (const n of [1, 2]) {
      ws.mergeCells(n, 1, n, intestazione.length);
      const c = ws.getCell(n, 1);
      c.value =
        n === 1
          ? "Edilizia in Cloud   /   " + nome + "   ·   " + ambito
          : "Quantità indicative dalle stanze selezionate. Verificare misure, confezioni e rese con le schede prodotto.";
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: n === 1 ? "FF15355B" : "FFFFF2DF" },
      };
      c.font = {
        name: "Calibri",
        size: n === 1 ? 15 : 11,
        bold: n === 1,
        color: { argb: n === 1 ? "FFFFFFFF" : "FF693808" },
      };
      c.alignment = { vertical: "middle", indent: 1, wrapText: true };
      ws.getRow(n).height = n === 1 ? 34 : 27;
    }
    const testa = ws.addRow(intestazione);
    testa.height = 24;
    testa.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF176A71" },
      };
      c.alignment = { vertical: "middle", indent: 1 };
    });
    for (const [i, d] of dati.entries()) {
      const row = ws.addRow(d);
      row.height = Math.min(
        405,
        Math.max(
          34,
          ...d.map(
            (v, k) =>
              Math.ceil(String(v).length / (larghezze[k] * 0.8)) * 16 + 8,
          ),
        ),
      );
      row.eachCell((c) => {
        if (typeof c.value === "number") c.numFmt = "#,##0.00";
        c.alignment = { vertical: "middle", wrapText: true, indent: 1 };
        if (i % 2 === 0)
          c.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF0F6FA" },
          };
      });
    }
    ws.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3, column: intestazione.length },
    };
  }
  foglio(
    "Materiali",
    ["Fase", "Materiale", "Quantità", "Unità", "Confezioni", "Calcolo"],
    [29, 37, 16, 12, 30, 57],
    ordinate.map((r) => [
      fasi.get(r.fase) ?? r.fase,
      r.materiale,
      r.quantita,
      r.unita,
      r.confezioni?.nome ?? "",
      r.come,
    ]),
  );
  foglio(
    "Per stanza",
    ["Ambiente", "Materiale", "Quantità", "Unità", "Fase"],
    [34, 47, 16, 12, 38],
    ordinate.flatMap((r) =>
      r.stanze.map((s) => [
        s.nome,
        r.materiale,
        s.valore,
        r.unita,
        fasi.get(r.fase) ?? r.fase,
      ]),
    ),
  );
  return libro.xlsx.writeBuffer();
}
