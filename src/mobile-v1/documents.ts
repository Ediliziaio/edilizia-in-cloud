import type { Workspace, Quote, Invoice } from "./model";
import { quoteTotals, money, num, gross } from "./model";

const safe = (s: string) =>
  s.replace(/[^\x20-\x7E\xA0-\xFF€]/g, " ").replace(/\s+/g, " ");
async function makeDocument(title: string, lines: string[]) {
  const { PDFDocument, StandardFonts, rgb } = await import("pdf-lib");
  const pdf = await PDFDocument.create(),
    regular = await pdf.embedFont(StandardFonts.Helvetica),
    bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage([595, 842]),
    y = 790;
  const draw = (text: string, size = 11, heavy = false) => {
    if (y < 65) {
      page = pdf.addPage([595, 842]);
      y = 790;
    }
    page.drawText(safe(text), {
      x: 42,
      y,
      size,
      font: heavy ? bold : regular,
      color: rgb(0.08, 0.18, 0.31),
    });
    y -= size + 11;
  };
  draw("EDILIZIA IN CLOUD", 19, true);
  draw("DOCUMENTO DIMOSTRATIVO - NON FISCALE", 9);
  y -= 18;
  draw(title, 17, true);
  y -= 12;
  for (const line of lines) {
    const words = safe(line).split(" ");
    let current = "";
    for (const word of words) {
      if (regular.widthOfTextAtSize(current + " " + word, 11) > 506) {
        draw(current);
        current = word;
      } else current += (current ? " " : "") + word;
    }
    draw(current || " ");
  }
  const pages = pdf.getPages();
  pages.forEach((p, i) =>
    p.drawText(`Preview V1 | Dati di esempio | ${i + 1}/${pages.length}`, {
      x: 42,
      y: 30,
      size: 9,
      font: regular,
      color: rgb(0.4, 0.45, 0.5),
    }),
  );
  return new Blob([(await pdf.save()) as Uint8Array<ArrayBuffer>], {
    type: "application/pdf",
  });
}
export function quoteDocument(q: Quote, data: Workspace) {
  const totals = quoteTotals(q),
    client = data.clients.find((c) => c.id === q.clientId);
  return makeDocument(`Preventivo ${q.number}`, [
    `Cliente: ${client?.name ?? ""}`,
    `Oggetto: ${q.title}`,
    " ",
    ...q.lines.map(
      (l, i) =>
        `${i + 1}. ${l.description} | ${num(l.quantity)} ${l.unit} x ${money(l.price)} = ${money(l.quantity * l.price)}`,
    ),
    " ",
    `Sconto: ${num(q.discount)}%`,
    `Imponibile: ${money(totals.net)}`,
    `IVA ${num(q.vat)}%: ${money(totals.tax)}`,
    `TOTALE: ${money(totals.total)}`,
    " ",
    q.notes || "Validita 30 giorni. Tempi di esecuzione da concordare.",
  ]);
}
export function invoiceDocument(i: Invoice, data: Workspace) {
  return makeDocument(`Riepilogo fattura ${i.number}`, [
    `Controparte: ${i.party}`,
    `Stato: ${i.status}`,
    `Scadenza: ${i.due}`,
    `Imponibile: ${money(i.net)}`,
    `IVA ${i.vat}%: ${money(gross(i.net, i.vat) - i.net)}`,
    `Totale: ${money(gross(i.net, i.vat))}`,
    ...i.allocations.map(
      (a) =>
        `${data.sites.find((s) => s.id === a.siteId)?.name ?? a.siteId}: ${money(a.net)} netto`,
    ),
    "Il documento originale non e disponibile nella demo. Questo e un riepilogo dei dati di esempio.",
  ]);
}
export function instructionsDocument(name: string, text: string) {
  return makeDocument(`Istruzioni - ${name}`, [
    text,
    " ",
    "Verificare sempre gli elaborati e il POS originali prima di iniziare i lavori.",
  ]);
}
export async function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
  return url;
}
