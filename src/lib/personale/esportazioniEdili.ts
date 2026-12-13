import {
  preparaExportEdile,
  csvEdile,
  type SnapshotEdile,
  type RigaRegistro,
} from "./registroEdile";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
export async function fileRegistroEdile(
  row: RigaRegistro<SnapshotEdile>,
  format: "csv" | "xlsx" | "pdf" | "json",
) {
  const s = row.dati,
    report = preparaExportEdile(s),
    title = "Registro ore " + s.mese;
  if (format === "json")
    return new Blob([JSON.stringify(row, null, 2)], {
      type: "application/json",
    });
  if (format === "csv")
    return new Blob([csvEdile(s)], { type: "text/csv;charset=utf-8" });
  if (format === "xlsx") {
    const { Workbook } = await import("exceljs");
    const book = new Workbook();
    book.creator = "Edilizia in Cloud";
    book.created = new Date(row.created_at);
    const summary = book.addWorksheet("Riepilogo");
    summary.columns = [{ width: 32 }, { width: 40 }];
    summary.addRows([
      [title],
      ["Documento", "Riepilogo per il consulente, non denuncia MUT/DUE"],
      ["ID copia storica", row.id],
      ["Creato il", row.created_at],
      ["Persona",s.personaNome??s.persona],["Azienda",s.aziendaNome??"Da verificare"],
      [],
      [
        "Causale",
        "Maturato minuti",
        "Fruito minuti",
        "Prenotato minuti",
        "Residuo minuti",
      ],
      ...report.saldi.map((x) => [
        x.causale,
        x.configurato ? x.maturato : "Da configurare",
        x.fruito,
        x.prenotato,
        x.residuo ?? "Da configurare",
      ]),
      [],
      ["Anomalie"],
      ...report.anomalie.map((x) => [x]),
    ]);
    const details = book.addWorksheet("Giornate");
    const keys = [
      "data",
      "causale",
      "minuti",
      "ore",
      "stato",
      "commessa",
      "cassa",
      "codiceCassa",
      "matricolaAzienda",
      "matricolaLavoratore",
      "piattaforma",
      "versione",
      "codiceDestinazione",
      "fonte",
      "straordinarioMinuti",
      "qualifica", "ccnl", "versioneCcnl", "livello", "integrativoTerritoriale", "motivoNonApplicabile",
    ] as const;
    details.columns = keys.map((key) => ({
      header: key,
      key,
      width: key === "causale" ? 35 : 22,
    }));
    for (const r of report.righe) details.addRow({ ...r, ore: r.minuti===null?null:r.minuti / 60 });
    details.views = [{ state: "frozen", ySplit: 1 }];
    details.autoFilter = { from: "A1", to: "U1" };
    for (const sheet of [summary, details]) {
      sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      sheet.getRow(1).fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF203B60" },
      };
    }
    summary.getColumn(3).width = 22;
    summary.getColumn(4).width = 24;
    summary.getColumn(5).width = 24;
    return new Blob([(await book.xlsx.writeBuffer()) as ArrayBuffer], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF();
  let y = 20;
  const line = (text: string, bold = false) => {
    doc.setFont("helvetica", bold ? "bold" : "normal");
    doc.setFontSize(bold ? 12 : 9);
    const lines = doc.splitTextToSize(text, 175) as string[];
    for (const l of lines) {
      if (y > 277) {
        doc.addPage();
        y = 20;
      }
      doc.text(l, 17, y);
      y += 5;
    }
    y += 2;
  };
  line(title, true);
  line("Riepilogo per il consulente - non denuncia MUT/DUE");
  line("Copia storica: " + row.id);
  line("Creato il: " + row.created_at);
  line("Persona: " + (s.personaNome??s.persona));if(s.aziendaNome)line("Azienda: "+s.aziendaNome);
  line("Saldi in minuti interi", true);
  for (const saldo of report.saldi)
    line(
      `${saldo.causale}: maturato ${saldo.configurato ? saldo.maturato : "da configurare"} | fruito ${saldo.fruito} | prenotato ${saldo.prenotato} | residuo ${saldo.residuo ?? "da configurare"}`,
    );
  if (report.anomalie.length) {
    line("Dati da completare", true);
    for (const a of report.anomalie) line(a);
  }
  line("Giornate del periodo", true);
  if (!report.righe.length) line("Nessuna assenza registrata per il periodo.");
  for (const r of report.righe)
    line(
      `${r.data} | ${r.causale} | ${r.minuti??"da verificare"} min | ${r.stato}\nCassa: ${r.cassa || "da configurare"} | codice ${r.codiceCassa || "-"} | causale destinataria ${r.codiceDestinazione || "-"}\nQualifica: ${r.qualifica || "da configurare"} | CCNL: ${r.ccnl} ${r.versioneCcnl} | livello: ${r.livello} | integrativo: ${r.integrativoTerritoriale || "-"}\nMatricola azienda: ${r.matricolaAzienda || "-"} | lavoratore: ${r.matricolaLavoratore || "-"}${r.motivoNonApplicabile ? " | Motivo: " + r.motivoNonApplicabile : ""}`,
    );
  for (let n = 1; n <= doc.getNumberOfPages(); n++) {
    doc.setPage(n);
    doc.setFontSize(8);
    doc.text(`${n} / ${doc.getNumberOfPages()}`, 190, 290, { align: "right" });
  }
  return doc.output("blob");
}
export async function scaricaRegistroEdile(
  row: RigaRegistro<SnapshotEdile>,
  format: "csv" | "xlsx" | "pdf" | "json",
) {
  scaricaBlob(
    await fileRegistroEdile(row, format),
    `registro-ore-${row.dati.mese}-${row.id.slice(0, 8)}.${format}`,
  );
}
