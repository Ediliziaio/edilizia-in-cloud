type Voce = { key: string; nome: string; cent: number; natura: string };
type Conto = {
  id: string;
  codice: string;
  natura: string;
  attivo: boolean;
  movimentabile: boolean;
};
const intestazione = [
  "Chiave",
  "Voce",
  "Dare",
  "Avere",
  "Codice conto",
  "Note",
];

export async function modelloConti(
  periodo: string,
  rows: Voce[],
  codici: Record<string, string>,
) {
  const { Workbook } = await import("exceljs");
  const libro = new Workbook();
  const foglio = libro.addWorksheet("Paghe", {
    views: [{ state: "frozen", ySplit: 2 }],
  });
  foglio.addRow(["Prima nota paghe", periodo]);
  foglio.addRow(intestazione);
  for (const r of rows) {
    foglio.addRow([
      r.key,
      r.nome,
      Math.max(r.cent, 0) / 100,
      Math.max(-r.cent, 0) / 100,
      codici[r.key] || "",
      "",
    ]);
  }
  [20, 46, 16, 16, 20, 40].forEach((w, i) => {
    foglio.getColumn(i + 1).width = w;
  });
  foglio.getRow(2).font = { bold: true };
  foglio.getColumn(5).numFmt = "@";
  for (const col of [3, 4]) foglio.getColumn(col).numFmt = "#,##0.00";
  return libro.xlsx.writeBuffer();
}

export async function leggiConti(
  bytes: ArrayBuffer,
  periodo: string,
  rows: Voce[],
  conti: Conto[],
) {
  const { Workbook } = await import("exceljs");
  const libro = new Workbook();
  await libro.xlsx.load(bytes);
  const f = libro.getWorksheet("Paghe");
  if (
    !f ||
    libro.worksheets.length !== 1 ||
    f.getCell("B1").value !== periodo ||
    f.rowCount !== rows.length + 2 ||
    f.columnCount !== 6 ||
    intestazione.some((v, i) => f.getRow(2).getCell(i + 1).value !== v)
  )
    throw new Error(
      "Usa il modello Excel scaricato per questo mese, con tutte le righe.",
    );
  const mappa: Record<string, string> = {};
  const note: Record<string, string> = {};
  for (let i = 3; i <= f.rowCount; i++) {
    const cell = (n: number) => f.getRow(i).getCell(n).value;
    const r = rows.find((v) => v.key === cell(1));
    if (
      !r ||
      Object.hasOwn(mappa, r.key) ||
      cell(2) !== r.nome ||
      cell(3) !== Math.max(r.cent, 0) / 100 ||
      cell(4) !== Math.max(-r.cent, 0) / 100
    )
      throw new Error(
        "Riga " +
          i +
          " duplicata o diversa dalla prima nota. Controlla voce, Dare e Avere.",
      );
    const codice = cell(5) ?? "";
    const nota = cell(6) ?? "";
    if (
      typeof codice !== "string" ||
      typeof nota !== "string" ||
      nota.length > 500
    )
      throw new Error(
        "Riga " +
          i +
          " · usa testo per il codice e le note (max 500 caratteri), senza formule.",
      );
    const crea = /\bda creare\b/i.test(nota);
    const candidati = conti.filter(
      (c) =>
        c.codice === codice.trim() &&
        c.attivo &&
        c.movimentabile &&
        c.natura === r.natura,
    );
    if (!crea && codice.trim() && candidati.length !== 1)
      throw new Error(
        "Riga " +
          i +
          " · conto inesistente, ambiguo o incompatibile con " +
          r.nome,
      );
    mappa[r.key] = crea || !codice.trim() ? "" : candidati[0].id;
    note[r.key] = nota;
  }
  return { mappa, note };
}
