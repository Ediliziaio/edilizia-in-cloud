export async function fileRegistro(
  format: "xlsx" | "pdf",
  title: string,
  subtitle: string,
  columns: string[],
  rows: string[][],
) {
  const navy = "19385F";
  if (format === "xlsx") {
    const { Workbook } = await import("exceljs");
    const book = new Workbook();
    const sheet = book.addWorksheet("Registro", {
      views: [{ state: "frozen", ySplit: 3 }],
    });
    sheet.columns = [15, 11, 26, 22, 32, 55, 34].map((width) => ({ width }));
    for (const line of [title, subtitle]) {
      const row = sheet.addRow([line]);
      sheet.mergeCells(row.number, 1, row.number, columns.length);
      row.height = 24;
      row.font = {
        bold: true,
        color: { argb: "FF" + navy },
        size: row.number === 1 ? 15 : 11,
      };
    }
    const header = sheet.addRow(columns);
    header.height = 22;
    header.eachCell((c) => {
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF" + navy },
      };
    });
    sheet.autoFilter = {
      from: { row: 3, column: 1 },
      to: { row: 3, column: columns.length },
    };
    for (const values of rows) {
      const row = sheet.addRow(values);
      row.alignment = { vertical: "middle", wrapText: true };
      if (row.number % 2 === 0)
        row.eachCell((c) => {
          c.fill = {
            type: "pattern",
            pattern: "solid",
            fgColor: { argb: "FFF0F5FB" },
          };
        });
    }
    return new Blob([new Uint8Array(await book.xlsx.writeBuffer())], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  const [engine, fonts] = await Promise.all([
    import("pdfmake/build/pdfmake.min.js"),
    import("pdfmake/build/vfs_fonts.js"),
  ]);
  engine.default.addVirtualFileSystem(fonts.default);
  const bytes = await engine.default
    .createPdf({
      pageSize: "A4",
      pageOrientation: "landscape",
      pageMargins: [30, 32, 30, 38],
      defaultStyle: { fontSize: 9, color: "#" + navy },
      footer: (page: number, total: number) => ({
        text: page + " / " + total,
        alignment: "right",
        margin: [0, 8, 30, 0],
      }),
      content: [
        { text: title, bold: true, fontSize: 18 },
        { text: subtitle, margin: [0, 6, 0, 14] },
        {
          layout: "noBorders",
          table: {
            headerRows: 1,
            widths: [56, 34, 94, 83, 115, "*", 100],
            body: [
              columns.map((text) => ({
                text,
                bold: true,
                color: "#FFFFFF",
                fillColor: "#" + navy,
                margin: [2, 4],
              })),
              ...rows.map((row, i) =>
                row.map((text) => ({
                  text,
                  margin: [2, 4],
                  fillColor: i % 2 ? "#FFFFFF" : "#F0F5FB",
                })),
              ),
            ],
          },
        },
      ],
    } as never)
    .getBuffer();
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}

// Non produrre file parziali se l'ordine cambia durante il download.
export async function interoRegistro<T extends { id: string; user_id: string }>(
  person: string,
  load: (offset: number) => Promise<{ totale: number; eventi: T[] }>,
) {
  const rows: T[] = [];
  const ids = new Set<string>();
  let total: number | undefined;
  do {
    const page = await load(rows.length);
    total ??= page.totale;
    if (total !== page.totale || (!page.eventi.length && rows.length < total))
      throw Error("Registro cambiato");
    for (const e of page.eventi) {
      if (e.user_id !== person || ids.has(e.id))
        throw Error("Registro cambiato");
      ids.add(e.id);
      rows.push(e);
    }
  } while (rows.length < total);
  if (!rows.length || rows.length !== total) throw Error("Registro cambiato");
  return rows;
}
