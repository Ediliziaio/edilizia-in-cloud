import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import {
  euro,
  livelli,
  piano,
  riepilogo,
  validaRiga,
  videoValido,
  type Proposta,
} from "./propostaCombinata";
export async function propostaPdf(p: Proposta) {
  if (
    !p.cliente.trim() ||
    !p.azienda.trim() ||
    !p.righe.every(validaRiga) ||
    !videoValido(p.video) ||
    !riepilogo(p.righe, 0).voci.length
  )
    throw Error("Proposta incompleta");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  let y = 0;
  function header(title: string) {
    pdf.setFillColor("#173748").rect(0, 0, 210, 35, "F");
    pdf
      .setTextColor("#B5E4DB")
      .setFont("helvetica", "bold")
      .setFontSize(10)
      .text(p.azienda, 16, 12, { maxWidth: 177 });
    pdf.setTextColor("#ffffff").setFontSize(19).text(title, 16, 27);
    y = 46;
  }
  function space(h: number, title: string) {
    if (y + h > 277) {
      pdf.addPage();
      header(title);
    }
  }
  const text = (s: string, x: number, dy = 0, size = 10, bold = false) => {
    pdf
      .setTextColor("#173748")
      .setFont("helvetica", bold ? "bold" : "normal")
      .setFontSize(size)
      .text(s, x, y + dy);
  };
  header("Proposta combinata");
  const destinatario = pdf
    .setFontSize(12)
    .splitTextToSize("Preparata per " + p.cliente, 177);
  for (const line of destinatario) {
    text(line, 16, 0, 12, true);
    y += 6;
  }
  y += 4;
  text(
    "Ogni soluzione include le voci dei livelli precedenti. Prezzi in euro.",
    16,
  );
  y += 12;
  for (const [i, nome] of livelli.entries()) {
    const s = riepilogo(p.righe, i);
    pdf.setFillColor(p.consigliata === i ? "#D5EDE4" : "#F2F5F6").roundedRect(16, y, 178, 29, 2, 2, "F");
    text(nome + (p.consigliata === i ? "  /  Consigliata" : ""), 21, 9, 14, true);
    text(euro(s.totale) + " IVA inclusa", 116, 9, 12, true);
    text(
      s.voci.length +
        (s.voci.length === 1 ? " voce   /   " : " voci   /   ") +
        s.giorni +
        (s.giorni === 1
          ? " giorno di lavoro"
          : " giorni di lavoro in sequenza"),
      21,
      17,
    );
    text(
      "Pagamenti indicativi senza interessi   " + piano(s.totale, p.rate),
      21,
      24,
      9,
    );
    y += 34;
  }
  text("Optional esclusi dai totali", 16, 1, 11, true);
  y += 8;
  const optional = p.righe.filter((r) => r.optional && !r.incluso);
  if (!optional.length) {
    text("Nessuna voce esclusa.", 16);
    y += 9;
  }
  for (const r of optional) {
    const lines = pdf
      .setFontSize(10)
      .splitTextToSize(
        livelli[r.livello] +
          "  /  " +
          r.descrizione +
          "   " +
          euro(Math.round(r.quantita * r.prezzo * 100)) +
          " + IVA " +
          r.iva +
          "%",
        174,
      );
    space(lines.length * 5 + 5, "Optional");
    for (const line of lines) {
      text(line, 16);
      y += 5;
    }
    y += 3;
  }
  if (p.video) {
    space(36, "Presentazione");
    pdf.addImage(await QRCode.toDataURL(p.video), "PNG", 16, y, 30, 30);
    text("Inquadra per vedere la presentazione", 50, 15, 11, true);
  }
  for (const [i, nome] of livelli.entries()) {
    const s = riepilogo(p.righe, i);
    pdf.addPage();
    header(nome);
    for (const { r, importo, inizio, fine } of s.voci) {
      const lines: string[] = pdf
        .setFont("helvetica", "bold")
        .setFontSize(10)
        .splitTextToSize(r.descrizione, 174);
      space(lines.length * 5 + 21, nome);
      for (const line of lines) {
        text(line, 16, 0, 10, true);
        y += 5;
      }
      text(
        r.quantita +
          " " +
          r.unita +
          " × " +
          euro(Math.round(r.prezzo * 100)) +
          "   /   IVA " +
          r.iva +
          "%",
        16,
      );
      text(euro(importo), 151, 0, 10, true);
      y += 5;
      text(
        "Giorni " +
          inizio +
          "–" +
          fine +
          (r.optional ? "   /   Optional incluso" : ""),
        16,
        2,
        8,
      );
      pdf.setFillColor("#E2E9EC").rect(75, y, 119, 2, "F");
      pdf
        .setFillColor("#23796F")
        .rect(
          75 + (119 * (inizio - 1)) / s.giorni,
          y,
          (119 * r.giorni) / s.giorni,
          2,
          "F",
        );
      y += 11;
    }
    space(23, nome);
    text("Imponibile " + euro(s.netto) + "     IVA " + euro(s.iva), 16);
    text("Totale " + euro(s.totale), 16, 10, 14, true);
  }
  for (let i = 1; i <= pdf.getNumberOfPages(); i++) {
    pdf.setPage(i);
    y = 287;
    text(
      "Proposta preliminare   /   Sequenza e pagamenti da concordare",
      16,
      0,
      9,
    );
    text(i + " / " + pdf.getNumberOfPages(), 178, 0, 9);
  }
  return pdf;
}
