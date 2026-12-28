import type { Row, Worksheet } from "exceljs";
import { neutralizeXlsxCell } from "@/lib/csvExport";
import type { FoglioPresenze } from "./hrFoglioPresenze";
import { aggiungiFoglioPresenze, foglioPresenzePdf } from "./hrFoglioPresenzeDocumenti";

export interface HrExportColumn {
  key: string;
  label: string;
  width?: number;
  /** Larghezza compatta in punti per colonne brevi, come i giorni del mese. */
  pdfWidth?: number;
  pdfDecimals?: number;
  type?: "text" | "number" | "date";
  hidden?: boolean;
  sumIf?: { sourceTable: string; sourceMatchKey: string; sourceValueKey: string; matchKey: string };
}
export interface HrExportTable {
  name: string;
  title: string;
  columns: HrExportColumn[];
  rows: Record<string, string | number | null>[];
  totalKeys?: string[];
  totalValues?: Record<string, number | null>;
  freezeColumns?: number;
  nuovaPagina?: boolean;
}
export interface HrExportPackage {
  title?: string;
  compactPdf?: boolean;
  companyName: string;
  month: string;
  state: string;
  revision: number | null;
  recipient: string;
  generatedAt: string;
  notes: string[];
  tables: HrExportTable[];
  /** Persone per giorni: se c'è, apre l'Excel e il PDF. */
  foglio?: FoglioPresenze;
}

const NAVY = "19324A";
const ORANGE = "AD460F";
const PALE = "E9EFF4";
const FIRST_ROW = 3;
/** «#,##0.######» mostrava «8,» al posto di 8, «Generale» arrotonda nelle colonne strette: il formato segue il numero. */
const formatoNumero = (n: number) => Number.isInteger(n) ? "#,##0" : "#,##0.0#####";
const numero = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 6 });

function metadati(p: HrExportPackage) {
  const istante = /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(p.generatedAt) ? new Date(p.generatedAt) : null;
  const generato = istante && Number.isFinite(istante.getTime()) ? new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome", dateStyle: "short", timeStyle: "long",
  }).format(istante) : p.generatedAt;
  return [["Azienda", p.companyName], ["Periodo", p.month], ["Stato del mese", p.state],
    ["Revisione", p.revision], ["Destinatario", p.recipient], ["Generato il", generato]] as const;
}

function dataExcel(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function valore(col: HrExportColumn, raw: string | number | null | undefined) {
  if (raw == null || (typeof raw === "number" && !Number.isFinite(raw))) return null;
  if (col.type === "number" && typeof raw === "string" && /^-?\d+(?:[.,]\d+)?$/.test(raw)) {
    const n = Number(raw.replace(",", "."));
    if (Number.isFinite(n)) return n;
  }
  if (col.type === "date" && typeof raw === "string") return dataExcel(raw) ?? raw;
  return raw;
}

function totale(tabella: HrExportTable, col: HrExportColumn): number | null {
  if (tabella.totalValues && Object.prototype.hasOwnProperty.call(tabella.totalValues, col.key)) return tabella.totalValues[col.key];
  let sum = 0;
  for (const r of tabella.rows) {
    const n = valore(col, r[col.key]);
    if (typeof n !== "number" || !Number.isFinite(n)) return null;
    sum += n;
  }
  return tabella.rows.length ? sum : null;
}

function noteDocumento(pack: HrExportPackage) {
  const incompleto = pack.tables.some(t => t.rows.length && t.columns.some(c => t.totalKeys?.includes(c.key) && totale(t, c) == null));
  return incompleto ? [...pack.notes, "I totali con dati mancanti restano da verificare."] : pack.notes;
}

function coloraRiga(riga: Row, sfondo: string, colore: string, size = 10) {
  riga.eachCell({ includeEmpty: true }, cell => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: `FF${sfondo}` } };
    cell.font = { name: "Arial", size, bold: true, color: { argb: `FF${colore}` } };
    cell.alignment = { vertical: "middle", wrapText: true };
  });
}

function nomeFoglio(originale: string, usati: Set<string>) {
  const base = originale.replace(/[\\/:?*[\]]/g, " ").trim().replace(/^'+|'+$/g, "") || "Dati";
  let nome = base.slice(0, 31).replace(/'+$/, "");
  for (let i = 2; usati.has(nome.toLowerCase()); i++) {
    const suffisso = ` (${i})`;
    nome = base.slice(0, 31 - suffisso.length) + suffisso;
  }
  usati.add(nome.toLowerCase());
  return nome;
}

type Foglio = { table: HrExportTable; sheet: Worksheet };

function riferimentoSomma(c: HrExportColumn, target: Foglio, fogli: Map<string, Foglio>) {
  const spec = c.sumIf;
  if (!spec) return null;
  const source = fogli.get(spec.sourceTable);
  if (!source) throw new Error(`Foglio sorgente assente per ${target.table.name}.${c.key}`);
  const lettera = (f: Foglio, key: string) => {
    const i = f.table.columns.findIndex(col => col.key === key);
    if (i < 0) throw new Error(`Colonna ${key} assente in ${f.table.name}`);
    return f.sheet.getColumn(i + 1).letter;
  };
  const quoted = `'${source.sheet.name.replace(/'/g, "''")}'`;
  // In un foglio vuoto si usa la prima riga dati libera. La riga dei totali viene aggiunta solo in presenza di dati.
  const last = FIRST_ROW + Math.max(0, source.table.rows.length - 1);
  const range = (key: string) => {
    const l = lettera(source, key);
    return `${quoted}!$${l}$${FIRST_ROW}:$${l}$${last}`;
  };
  const matches = range(spec.sourceMatchKey), amounts = range(spec.sourceValueKey), id = lettera(target, spec.matchKey);
  return (row: number) => `SUMIF(${matches},"="&SUBSTITUTE(SUBSTITUTE(SUBSTITUTE($${id}${row},"~","~~"),"*","~*"),"?","~?"),${amounts})`;
}

export async function creaHrXlsx(pack: HrExportPackage): Promise<ArrayBuffer> {
  const { Workbook } = (await import("exceljs")).default;
  const wb = new Workbook();
  wb.creator = "Edilizia in Cloud";
  wb.title = `${pack.title ?? "Prospetto mensile"} ${pack.month} · ${pack.companyName}`;
  wb.calcProperties.fullCalcOnLoad = true;
  if (pack.foglio) aggiungiFoglioPresenze(wb, pack.foglio, pack);
  const primo = pack.tables[0]?.name === "Mese" && pack.tables.some(t => t.name === "Commesse per persona") ? pack.tables[0] : null;
  const apertura = primo ? wb.addWorksheet(primo.name, { views: [{ state: "frozen", ySplit: 2, xSplit: 1 }] }) : null;
  const info = wb.addWorksheet("Informazioni");
  info.columns = [{ width: 23 }, { width: 82 }];
  info.mergeCells("A1:B1");
  info.getCell("A1").value = neutralizeXlsxCell(pack.title ?? "Prospetto mensile del personale");
  coloraRiga(info.getRow(1), NAVY, "FFFFFF", 16);
  info.getRow(1).height = 36;
  for (const [label, v] of [...metadati(pack), ...noteDocumento(pack).map(n => ["Nota", n] as const)]) {
    const r = info.addRow([label, neutralizeXlsxCell(v)]);
    r.font = { name: "Arial", size: 11 };
    r.alignment = { vertical: "top", wrapText: true };
    r.getCell(1).font = { name: "Arial", size: 11, bold: true, color: { argb: `FF${ORANGE}` } };
  }
  const names = new Set(["informazioni", "history", ...(pack.foglio ? ["presenze"] : [])]);
  if (primo) names.add(primo.name.toLowerCase());
  const fogli = new Map<string, Foglio>();
  for (const table of pack.tables) {
    if (!table.columns.length || fogli.has(table.name)) throw new Error(`Struttura foglio non valida: ${table.name}`);
    const sheet = table === primo && apertura ? apertura : wb.addWorksheet(nomeFoglio(table.name, names), { views: [{ state: "frozen", ySplit: 2,
      ...(table.freezeColumns ? { xSplit: Math.min(table.columns.length, Math.max(0, Math.floor(table.freezeColumns))) } : {}) }] });
    fogli.set(table.name, { table, sheet });
  }
  for (const target of fogli.values()) {
    const { sheet, table } = target;
    for (const [i, col] of table.columns.entries()) {
      const x = sheet.getColumn(i + 1);
      x.hidden = !!col.hidden;
      x.width = Math.min(60, Math.max(6, col.width ?? col.label.length + 4));
      x.font = { name: "Arial", size: 10 };
      x.alignment = { vertical: "top", wrapText: true };
      if (col.type === "number" || col.sumIf) x.numFmt = "General";
      if (col.type === "date") x.numFmt = "dd/mm/yyyy";
    }
    const primaVisibile = Math.max(0, table.columns.findIndex(c => !c.hidden)) + 1;
    if (table.columns.length > primaVisibile) sheet.mergeCells(1, primaVisibile, 1, table.columns.length);
    sheet.getCell(1, primaVisibile).value = neutralizeXlsxCell(table.title);
    coloraRiga(sheet.getRow(1), NAVY, "FFFFFF", 15);
    sheet.getRow(1).height = 32;
    const headers = sheet.addRow(table.columns.map(c => neutralizeXlsxCell(c.label)));
    coloraRiga(headers, ORANGE, "FFFFFF");
    headers.height = 32;
    const formule = table.columns.map(col => riferimentoSomma(col, target, fogli));
    for (const r of table.rows) {
      const line = sheet.addRow([]);
      table.columns.forEach((c, i) => {
        const v = valore(c, r[c.key]);
        const formula = formule[i];
        line.getCell(i + 1).value = formula && typeof v === "number" && Number.isFinite(v)
          ? { formula: formula(line.number), result: v } : neutralizeXlsxCell(v);
        if (typeof v === "number") line.getCell(i + 1).numFmt = formatoNumero(v);
      });
    }
    const last = sheet.rowCount;
    sheet.autoFilter = { from: { row: 2, column: 1 }, to: { row: last, column: table.columns.length } };
    if (table.totalKeys?.length && table.rows.length) {
      const totals = sheet.addRow(table.columns.map(c => table.totalKeys?.includes(c.key) ? null : ""));
      const label = table.columns.findIndex(c => !c.hidden && !table.totalKeys?.includes(c.key));
      if (label >= 0) totals.getCell(label + 1).value = "Totale";
      table.columns.forEach((c, i) => {
        if (!table.totalKeys?.includes(c.key)) return;
        const n = totale(table, c);
        if (n == null) return;
        const col = sheet.getColumn(i + 1).letter;
        totals.getCell(i + 1).value = { formula: `SUM(${col}${FIRST_ROW}:${col}${last})`, result: n };
        totals.getCell(i + 1).numFmt = formatoNumero(n);
      });
      coloraRiga(totals, PALE, NAVY);
      totals.height = 24;
    }
  }
  if (primo && apertura) {
    const { schedeDipendenti } = await import("./hrExportSummary");
    const sezioni = schedeDipendenti(primo, new Map(pack.tables.map(t => [t.name, t])));
    let scheda: Worksheet | undefined;
    let indice = 0;
    for (const sezione of sezioni) {
      if (sezione.nuovaPagina) {
        const nome = nomeFoglio("Scheda " + (++indice), names);
        scheda = wb.addWorksheet(nome, { views: [{ state: "frozen", ySplit: 1 }],
          pageSetup: { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: "1:1" } });
        scheda.columns = [20, 23, 36, 40, 18, 19, 18, 18, 46].map(width => ({ width }));
        const link = apertura.getCell(FIRST_ROW + indice - 1, 1);
        link.value = { text: String(link.value), hyperlink: "#'" + nome + "'!A1" };
        link.font = { name: "Arial", size: 10, underline: true, color: { argb: "FF155DA1" } };
      }
      if (!scheda) throw new Error("Scheda dipendente senza intestazione.");
      if (!sezione.nuovaPagina) scheda.addRow([]);
      const titolo = scheda.addRow([neutralizeXlsxCell(sezione.nuovaPagina ? `${sezione.title}   ·   ${pack.companyName}   ·   ${pack.month}` : sezione.title)]);
      scheda.mergeCells(titolo.number, 1, titolo.number, 9);
      coloraRiga(titolo, NAVY, "FFFFFF", 12);
      titolo.height = 26;
      const intestazione = scheda.addRow(sezione.columns.map(c => c.label));
      coloraRiga(intestazione, PALE, NAVY);
      intestazione.height = 26;
      for (const r of sezione.rows) {
        const linea = scheda.addRow(sezione.columns.map(c => neutralizeXlsxCell(valore(c, r[c.key]))));
        linea.alignment = { vertical: "top", wrapText: true };
        sezione.columns.forEach((c,i) => {
          const cella = linea.getCell(i + 1);
          if (c.type === "date") cella.numFmt = "dd/mm/yyyy";
          if (typeof cella.value === "number") cella.numFmt = formatoNumero(cella.value);
        });
      }
    }
  }
  return new Uint8Array(await wb.xlsx.writeBuffer()).buffer;
}

const PDF_WIDTH = 841.89 - 56;
const RIGA_PDF: HrExportColumn = { key: "", label: "Riga", type: "number" };

// Nei gruppi successivi si possono ritrovare anche righe omonime sulla stessa data.
function gruppiPdf(columns: HrExportColumn[]) {
  const visibili = columns.filter(c => !c.hidden);
  const spazio = (c: HrExportColumn) => c === RIGA_PDF ? 34 :
    (c.pdfWidth != null && Number.isFinite(c.pdfWidth) && c.pdfWidth >= 24 && c.pdfWidth <= 145
      ? c.pdfWidth : Math.min(145, Math.max(54, (c.width ?? Math.max(17, c.label.length)) * 3.2))) + 8;
  const larghezza = (cols: HrExportColumn[]) => cols.reduce((s, col) => s + spazio(col), 0);
  const gruppi: HrExportColumn[][] = [];
  // Un lieve adattamento delle larghezze evita pagine aggiuntive per un solo campo corto.
  const soglia = PDF_WIDTH * 1.12;
  if (larghezza(visibili) <= soglia) {
    if (visibili.length) gruppi.push(visibili);
  } else {
    const giorno = visibili.find(c => c.type === "date" && ["giorno", "data"].includes(c.key));
    const identificativi = [...new Set([RIGA_PDF, ...visibili.slice(0, 2), ...(giorno ? [giorno] : [])])];
    let gruppo = [...identificativi];
    for (const c of visibili.filter(col => !identificativi.includes(col))) {
      if (larghezza(gruppo) + spazio(c) > soglia && gruppo.length > identificativi.length) {
        gruppi.push(gruppo);
        gruppo = [...identificativi];
      }
      gruppo.push(c);
    }
    gruppi.push(gruppo);
  }
  return gruppi.map(cols => {
    const peso = larghezza(cols);
    return { cols, widths: cols.map(c => (PDF_WIDTH - 8 * cols.length - 1) * spazio(c) / peso) };
  });
}

function testoPdf(c: HrExportColumn, raw: string | number | null | undefined) {
  const v = valore(c, raw);
  if (v instanceof Date) return v.toISOString().slice(0, 10).split("-").reverse().join("/");
  if (typeof v === "number") {
    if (c.pdfDecimals != null && Number.isInteger(c.pdfDecimals) && c.pdfDecimals >= 0 && c.pdfDecimals <= 6) {
      const formato = new Intl.NumberFormat("it-IT", { maximumFractionDigits: c.pdfDecimals });
      const minimo = 10 ** -c.pdfDecimals;
      if (v !== 0 && Math.abs(v) < minimo / 2) return `${v > 0 ? "<" : ">"}${formato.format(v > 0 ? minimo : -minimo)}`;
      return formato.format(v);
    }
    return numero.format(v);
  }
  return v ?? "—";
}

export async function creaHrPdf(pack: HrExportPackage): Promise<Uint8Array> {
  const [motore, fonts] = await Promise.all([import("pdfmake/build/pdfmake.min.js"), import("pdfmake/build/vfs_fonts.js")]);
  motore.default.addVirtualFileSystem(fonts.default);
  const content: object[] = [
    ...(pack.foglio ? foglioPresenzePdf(pack.foglio, pack, PDF_WIDTH) : []),
    { text: pack.title ?? "Prospetto mensile del personale", bold: true, fontSize: 21, color: `#${NAVY}`, margin: [0, 0, 0, 4], ...(pack.foglio ? { pageBreak: "before" } : {}) },
    { text: pack.companyName, bold: true, fontSize: 14, margin: [0, 0, 0, 6] },
    { text: metadati(pack).slice(1).map(([label, v]) => `${label}  ${v ?? "—"}`).join("    ·    "), margin: [0, 0, 0, 8] },
    ...noteDocumento(pack).map(text => ({ text, margin: [0, 0, 0, 3] })),
  ];
  for (const tabella of pack.tables) {
    const gruppi = gruppiPdf(tabella.columns);
    for (const [i, { cols, widths }] of gruppi.entries()) {
      const titolo = gruppi.length === 1 ? tabella.title : `${tabella.title}  ·  Gruppo colonne ${i + 1} di ${gruppi.length}`;
      const corpo: object[][] = [
        [{ text: titolo, colSpan: cols.length, bold: true, color: "#FFFFFF", fillColor: `#${NAVY}`, fontSize: 12 }, ...cols.slice(1).map(() => ({}))],
        cols.map(c => ({ text: c.label, alignment: c.type === "number" || c.sumIf ? "right" : "left", bold: true, color: `#${ORANGE}`, fillColor: "#F8EDE6" })),
      ];
      let mantieniRigheIntere = true;
      for (const [indice, row] of tabella.rows.entries()) corpo.push(cols.map(c => {
        const text = c === RIGA_PDF ? String(indice + 1) : testoPdf(c, row[c.key]);
        // Una riga più alta della pagina non può essere un blocco indivisibile in pdfmake.
        if (text.length > 120 || text.split(/\r\n|[\r\n]/).length > 6) mantieniRigheIntere = false;
        return { text, alignment: c.type === "number" || c.sumIf ? "right" : "left", wordBreak: /\S{16}/.test(text) ? "break-all" : "normal" };
      }));
      if (!tabella.rows.length) corpo.push([{ text: "Nessuna registrazione nel periodo", colSpan: cols.length }, ...cols.slice(1).map(() => ({}))]);
      else if (cols.some(c => tabella.totalKeys?.includes(c.key))) {
        const labelIndex = cols.findIndex(c => c !== RIGA_PDF && !tabella.totalKeys?.includes(c.key));
        corpo.push(cols.map((c, j) => ({ text: tabella.totalKeys?.includes(c.key) ? testoPdf(c, totale(tabella, c)) : j === labelIndex ? "Totale" : "",
          alignment: tabella.totalKeys?.includes(c.key) ? "right" : "left", bold: true, fillColor: `#${PALE}` })));
      }
      content.push({ ...(tabella.nuovaPagina && !i ? { pageBreak: "before" } : {}),
        margin: [0, 10, 0, 0], table: { widths, headerRows: 2, dontBreakRows: mantieniRigheIntere, body: corpo }, layout: {
        hLineWidth: () => 0.35, vLineWidth: () => 0, hLineColor: () => "#D3DFE8",
        paddingLeft: () => 4, paddingRight: () => 4, paddingTop: () => pack.compactPdf ? 1.5 : 3, paddingBottom: () => pack.compactPdf ? 1.5 : 3,
      } });
    }
  }
  return motore.default.createPdf({ info: { title: `${pack.title ?? "Presenze"} ${pack.month} · ${pack.companyName}`, author: pack.companyName },
    pageSize: "A4", pageOrientation: "landscape", pageMargins: [28, 38, 28, 34],
    defaultStyle: { font: "Roboto", fontSize: 9, color: "#24394B" }, content,
    header: { text: `Edilizia in Cloud  /  Personale  /  ${pack.month}`, color: `#${ORANGE}`, bold: true, fontSize: 9, margin: [28, 15, 28, 0] },
    footer: (page: number, pages: number) => ({ text: `${pack.month}   ·   Pagina ${page} di ${pages}`, alignment: "right", color: `#${NAVY}`, fontSize: 9, margin: [28, 10, 28, 0] }),
  } as never).getBuffer();
}
