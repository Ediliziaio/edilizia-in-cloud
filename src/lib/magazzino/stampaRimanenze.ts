/**
 * Rimanenze a una data e foglio di conta, su carta e in Excel.
 *
 * Le righe arrivano già calcolate dal server (`magazzino_rimanenze_al`): sono le stesse che sommano
 * contabilità e controllo di gestione, qui non si ricalcola niente. Un costo che non arriva (chi
 * stampa non vede i costi) resta «—», mai zero.
 * I documenti sono sempre in italiano: vanno in contabilità, e i caratteri del PDF non hanno l'arabo.
 */
import { neutralizeXlsxCell } from "@/lib/csvExport";
import { formatCurrency } from "@/lib/formatters";
import { formattaQuantitaMovimento as quantita } from "./quantitaMovimento";
import { warehouseRpc } from "./protocolloMovimenti";

export interface RigaRimanenza {
  id: string; nome: string; codice: string | null; warehouse_id: string | null; magazzino: string | null;
  quantita: number; unita: string | null; costo: number | null; valore: number | null; senza_costo: boolean | null;
}
export interface Rimanenze {
  data: string; costi_visibili: boolean; parziale: boolean; articoli: number;
  valore: number | null; senza_costo: number | null; righe: RigaRimanenza[];
}

export async function leggiRimanenze(companyId: string, data: string, warehouseId: string | null): Promise<Rimanenze> {
  const r = await warehouseRpc("magazzino_rimanenze_al", { p_company: companyId, p_data: data, p_warehouse: warehouseId });
  if (r.error) throw r.error;
  const esito = r.data as Rimanenze | null;
  if (!esito || esito.data !== data || !Array.isArray(esito.righe)) throw new Error("Rimanenze non verificate per la data scelta.");
  return esito;
}

export const giornoIt = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");
const euro = (v: number | null) => (v === null ? "—" : formatCurrency(v));
const costoUnitario = (v: number | null) => (v === null ? "—" : `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`);

interface Colonna { titolo: string; larghezza: number; destra?: boolean }
interface Tavola { titolo: string; sotto: string[]; colonne: Colonna[]; righe: string[][]; totale?: string[]; coda?: { titolo: string; righe: string[] } }

export function tavolaRimanenze(r: Rimanenze, azienda: string, magazzino: string | null): Tavola {
  const senza = r.righe.filter((x) => x.senza_costo);
  return {
    titolo: `Rimanenze di magazzino al ${giornoIt(r.data)}`,
    sotto: [azienda, magazzino ? `Magazzino: ${magazzino}` : r.parziale ? "Solo i magazzini assegnati a chi stampa: non è il totale dell'azienda" : "Tutti i magazzini",
      r.costi_visibili ? "Valore: quantità alla data × costo medio alla data" : "Costi e valori non visibili con i permessi di chi stampa"],
    colonne: [{ titolo: "Articolo", larghezza: 92 }, { titolo: "Codice", larghezza: 34 }, { titolo: "Magazzino", larghezza: 42 },
      { titolo: "Quantità", larghezza: 26, destra: true }, { titolo: "Unità", larghezza: 17 }, { titolo: "Costo", larghezza: 28, destra: true }, { titolo: "Valore", larghezza: 34, destra: true }],
    righe: r.righe.map((x) => [x.nome, x.codice ?? "", x.magazzino ?? "", quantita(Number(x.quantita)), x.unita ?? "", x.senza_costo ? "senza costo" : costoUnitario(x.costo), euro(x.valore)]),
    totale: [`Totale · ${r.articoli} ${r.articoli === 1 ? "articolo" : "articoli"}`, "", "", "", "", "", euro(r.valore)],
    coda: senza.length ? { titolo: `Articoli senza costo (${senza.length}): contano zero nel totale`, righe: senza.map((x) => [x.nome, x.codice, x.magazzino, `${quantita(Number(x.quantita))} ${x.unita ?? ""}`.trim()].filter(Boolean).join(" · ")) } : undefined,
  };
}

export interface RigaFoglioConta { nome: string; codice: string | null; zona: string | null; unita: string | null; attesa: number | null }
export function tavolaFoglioConta(righe: RigaFoglioConta[], testata: { azienda: string; magazzino: string; ambito: string | null; data: string | null; stampato: string }): Tavola {
  const conAttesa = righe.some((r) => r.attesa !== null);
  return {
    titolo: "Foglio di conta del magazzino",
    sotto: [testata.azienda, [testata.magazzino, testata.ambito].filter(Boolean).join(" · "),
      `${testata.data ? `Vale per il ${giornoIt(testata.data)} · ` : ""}Stampato il ${testata.stampato}: finché conti non spostare merce`, "Contato da: ______________________   Data: ______________"],
    colonne: [{ titolo: "Zona", larghezza: 38 }, { titolo: "Articolo", larghezza: conAttesa ? 104 : 130 }, { titolo: "Codice", larghezza: 40 }, { titolo: "Unità", larghezza: 17 },
      ...(conAttesa ? [{ titolo: "Attesa", larghezza: 26, destra: true }] : []), { titolo: "Contata", larghezza: 48 }],
    righe: righe.map((r) => [r.zona ?? "", r.nome, r.codice ?? "", r.unita ?? "", ...(conAttesa ? [r.attesa === null ? "" : quantita(Number(r.attesa))] : []), ""]),
  };
}

/** Una tabella che va a capo e ripete la testata a ogni pagina. */
export async function pdfTavola(t: Tavola) {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const SX = 12, DX = 285, FONDO = 196;
  let y = 0;
  const cella = (testo: string | string[], i: number, yy: number) => {
    const x = SX + t.colonne.slice(0, i).reduce((s, c) => s + c.larghezza, 0);
    const c = t.colonne[i];
    doc.text(testo, c.destra ? x + c.larghezza - 2 : x + 2, yy, c.destra ? { align: "right" } : undefined);
  };
  const testataTabella = () => {
    doc.setFillColor(232, 239, 247).rect(SX, y, DX - SX, 7, "F");
    doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(25, 49, 82);
    t.colonne.forEach((c, i) => cella(c.titolo, i, y + 4.8));
    doc.setFont("helvetica", "normal").setTextColor(30);
    y += 7;
  };
  const nuovaPagina = (conTabella: boolean) => { doc.addPage(); y = 14; if (conTabella) testataTabella(); };

  doc.setFont("helvetica", "bold").setFontSize(14).setTextColor(25, 49, 82).text(t.titolo, SX, 15);
  doc.setFont("helvetica", "normal").setFontSize(9).setTextColor(80);
  t.sotto.forEach((s, i) => doc.text(s, SX, 21 + i * 4.5));
  y = 21 + t.sotto.length * 4.5;
  testataTabella();
  const scrivi = (celle: string[], forte = false) => {
    doc.setFont("helvetica", forte ? "bold" : "normal").setFontSize(8);
    const testi = celle.map((c, i) => doc.splitTextToSize(c, t.colonne[i].larghezza - 4) as string[]);
    const alta = Math.max(...testi.map((x) => x.length)) * 3.6 + 2.6;
    if (y + alta > FONDO) { nuovaPagina(true); doc.setFont("helvetica", forte ? "bold" : "normal"); }
    testi.forEach((x, i) => cella(x, i, y + 4));
    y += alta;
    doc.setDrawColor(222).line(SX, y, DX, y);
  };
  t.righe.forEach((r) => scrivi(r));
  if (t.totale) scrivi(t.totale, true);
  if (t.coda) {
    y += 7;
    if (y + 12 > FONDO) nuovaPagina(false);
    doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(25, 49, 82).text(t.coda.titolo, SX, y);
    doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(30);
    y += 5;
    for (const riga of t.coda.righe) for (const pezzo of doc.splitTextToSize(riga, DX - SX) as string[]) {
      if (y > FONDO) nuovaPagina(false);
      doc.text(pezzo, SX, y); y += 4;
    }
  }
  const pagine = doc.getNumberOfPages();
  for (let p = 1; p <= pagine; p++) { doc.setPage(p); doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(110).text(`Pagina ${p} di ${pagine}`, DX, 204, { align: "right" }); }
  return doc;
}

/** Due fogli: le rimanenze (numeri veri, il totale è una formula) e gli articoli senza costo. */
export async function excelRimanenze(r: Rimanenze, azienda: string, magazzino: string | null) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Rimanenze");
  const t = tavolaRimanenze(r, azienda, magazzino);
  ws.addRow([t.titolo]).font = { bold: true, size: 14 };
  t.sotto.forEach((s) => ws.addRow([neutralizeXlsxCell(s)]));
  ws.addRow([]);
  const testata = ws.addRow(["Articolo", "Codice", "Magazzino", "Quantità", "Unità", ...(r.costi_visibili ? ["Costo medio", "Valore", "Nota"] : [])]);
  testata.font = { bold: true };
  const prima = testata.number + 1;
  for (const x of r.righe) ws.addRow([neutralizeXlsxCell(x.nome), neutralizeXlsxCell(x.codice ?? ""), neutralizeXlsxCell(x.magazzino ?? ""), Number(x.quantita), x.unita ?? "",
    ...(r.costi_visibili ? [Number(x.costo ?? 0), Number(x.valore ?? 0), x.senza_costo ? "Senza costo" : ""] : [])]);
  if (r.costi_visibili) {
    const ultima = prima + r.righe.length - 1;
    ws.addRow(["Totale", "", "", "", "", "", r.righe.length ? { formula: `SUM(G${prima}:G${ultima})`, result: Number(r.valore ?? 0) } : 0]).font = { bold: true };
    ws.getColumn(6).numFmt = '#,##0.00## "€"'; ws.getColumn(7).numFmt = '#,##0.00 "€"';
    const senza = r.righe.filter((x) => x.senza_costo);
    const foglio = wb.addWorksheet("Senza costo");
    foglio.addRow(["Articolo", "Codice", "Magazzino", "Quantità", "Unità"]).font = { bold: true };
    for (const x of senza) foglio.addRow([neutralizeXlsxCell(x.nome), neutralizeXlsxCell(x.codice ?? ""), neutralizeXlsxCell(x.magazzino ?? ""), Number(x.quantita), x.unita ?? ""]);
    [48, 18, 24, 12, 10].forEach((w, i) => { foglio.getColumn(i + 1).width = w; });
  }
  [48, 18, 24, 12, 10, 14, 16, 14].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  ws.views = [{ state: "frozen", ySplit: testata.number }];
  return wb;
}

export async function scaricaExcel(wb: Awaited<ReturnType<typeof excelRimanenze>>, nome: string) {
  const url = URL.createObjectURL(new Blob([await wb.xlsx.writeBuffer()], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
