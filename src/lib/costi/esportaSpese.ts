export async function esportaSpese(tipo: "Excel" | "PDF", titoli: string[], righe: (string | number)[][]) {
  if (tipo === "Excel") {
    const { Workbook } = await import("exceljs");
    const libro = new Workbook();
    const pagina = libro.addWorksheet("Spese", { views: [{ state: "frozen", ySplit: 1 }] });
    pagina.addRow(titoli).font = { bold: true };
    pagina.addRows(righe);
    pagina.columns.forEach((c, i) => {
      c.width = i === 1 || i === 4 ? 36 : 20;
      if ([6, 7, 8].includes(i)) c.numFmt = "#,##0.00";
    });
    const url = URL.createObjectURL(
      new Blob([await libro.xlsx.writeBuffer()], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "Spese.xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
    return;
  }
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm" });
  let y = 14;
  function testata() {
    pdf.setFontSize(15);
    pdf.text("Spese e ricevute", 12, 14);
    pdf.setFontSize(9);
    pdf.text(String(pdf.getNumberOfPages()), 282, 14, { align: "right" });
    y = 23;
  }
  testata();
  for (const r of righe) {
    const testo = r
      .map(
        (v, i) => titoli[i] + " · " + (typeof v === "number" ? v.toFixed(2).replace(".", ",") + " €" : v || "—"),
      )
      .join("    |    ");
    const linee: string[] = pdf.splitTextToSize(testo, 270);
    for (const l of linee) {
      if (y > 195) {
        pdf.addPage();
        testata();
      }
      pdf.text(l, 12, y);
      y += 5;
    }
    y += 3;
  }
  pdf.save("Spese.pdf");
}
