/** Il foglio presenze disegnato: in Excel (pronto da stampare su un A4) e in PDF. */
import type { Workbook } from "exceljs";
import { neutralizeXlsxCell } from "@/lib/csvExport";
import type { FoglioPresenze } from "./hrFoglioPresenze";

interface Testata { companyName: string; month: string; state: string }
const NAVY = "19324A", ARANCIO = "FBD9B5", GRIGIO = "E7EBEF", TOTALE = "DCE6EF", BORDO = "C3CED8";
const titolo = (t: Testata) => `Presenze ${new Date(`${t.month}-01T12:00:00Z`).toLocaleDateString("it-IT", { month: "long", year: "numeric", timeZone: "UTC" })} · ${t.companyName}`;
const sotto = (f: FoglioPresenze, t: Testata) => [`Stato del mese: ${t.state}.`, ...f.avvisi].join("  ");
/** Zero giorni o zero ore dicono qualcosa; zero ferie riempie solo la tabella. */
const sempre = (key: string) => key === "giorni" || key === "ordinarie";
// Il formato «Generale» in una colonna stretta arrotonda: 100,5 diventava 100.
const formato = (n: number) => Number.isInteger(n) ? "0" : "0.0#";
const conCodice = (f: FoglioPresenze) => f.righe.some((r) => r.codice);

export function aggiungiFoglioPresenze(wb: Workbook, f: FoglioPresenze, testata: Testata) {
  const codice = conCodice(f), primo = codice ? 3 : 2, primoTotale = primo + f.giorni.length, ultima = primoTotale + f.colonne.length - 1;
  const s = wb.addWorksheet("Presenze", {
    views: [{ state: "frozen", xSplit: primo - 1, ySplit: 3 }],
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true,
      printTitlesRow: "1:3", margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.35, header: 0.1, footer: 0.15 } },
    headerFooter: { oddFooter: "&R&8Pagina &P di &N" },
  });
  const pieno = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: `FF${argb}` } });
  const lato = { style: "thin" as const, color: { argb: `FF${BORDO}` } }, bordo = { top: lato, left: lato, bottom: lato, right: lato };
  s.getColumn(1).width = Math.min(34, Math.max(20, ...f.righe.map((r) => r.persona.length + 2)));
  if (codice) s.getColumn(2).width = Math.min(19, Math.max(11, ...f.righe.map((r) => r.codice.length + 2)));
  f.giorni.forEach((_, i) => { s.getColumn(primo + i).width = 5.6; });
  f.colonne.forEach((_, i) => { s.getColumn(primoTotale + i).width = 10.5; });

  s.mergeCells(1, 1, 1, ultima); s.mergeCells(2, 1, 2, ultima);
  Object.assign(s.getCell(1, 1), { value: neutralizeXlsxCell(titolo(testata)), font: { name: "Arial", size: 16, bold: true, color: { argb: `FF${NAVY}` } }, alignment: { vertical: "middle" } });
  Object.assign(s.getCell(2, 1), { value: neutralizeXlsxCell(sotto(f, testata)), font: { name: "Arial", size: 10, color: { argb: "FF5B6B7A" } }, alignment: { vertical: "middle", wrapText: true } });
  s.getRow(1).height = 28; s.getRow(2).height = f.avvisi.length > 1 ? 30 : 20;

  const testa = s.getRow(3);
  testa.height = 34;
  testa.values = ["Persona", ...(codice ? ["Matricola o cod. fiscale"] : []), ...f.giorni.map((g) => `${g.numero}\n${g.settimana}`), ...f.colonne.map((c) => c.label)];
  for (let i = 1; i <= ultima; i++) Object.assign(testa.getCell(i), { fill: pieno(NAVY), border: bordo, font: { name: "Arial", size: 9, bold: true, color: { argb: "FFFFFFFF" } },
    alignment: { vertical: "middle", horizontal: i < primo ? "left" : "center", wrapText: true } });

  for (const r of f.righe) {
    const riga = s.addRow([neutralizeXlsxCell(r.persona), ...(codice ? [neutralizeXlsxCell(r.codice)] : []), ...r.celle.map((c) => c?.testo ?? null), ...f.colonne.map((c) => r.totali[c.key] || (sempre(c.key) ? 0 : null))]);
    riga.height = r.celle.some((c) => typeof c?.testo === "string" && c.testo.includes("\n")) ? 28 : 19;
    for (let i = 1; i <= ultima; i++) {
      const cella = riga.getCell(i), g = f.giorni[i - primo], c = g ? r.celle[i - primo] : null, numero = typeof cella.value === "number";
      Object.assign(cella, { border: bordo, font: { name: "Arial", size: 10, bold: i === 1 || i >= primoTotale || (!!c && !numero) },
        // Un numero troppo largo in Excel diventa ####: si rimpicciolisce.
        alignment: { vertical: "middle", horizontal: i < primo ? "left" : "center", ...(numero ? { shrinkToFit: true } : { wrapText: true }) } });
      if (g && typeof cella.value === "number") cella.numFmt = formato(cella.value);
      if (c?.controlla) cella.fill = pieno(ARANCIO);
      else if (g?.festivo) cella.fill = pieno(GRIGIO);
      else if (i >= primoTotale) cella.fill = pieno("F4F7FA");
    }
  }
  if (f.righe.length) {
    const prima = 4, last = s.rowCount;
    const riga = s.addRow(["Totale", ...(codice ? [""] : []), ...f.perGiorno.map((n) => n || null), ...f.colonne.map((c, i) => {
      const l = s.getColumn(primoTotale + i).letter;
      return { formula: `SUM(${l}${prima}:${l}${last})`, result: f.totali[c.key] ?? 0 };
    })]);
    riga.height = 22;
    f.perGiorno.forEach((n, i) => { riga.getCell(primo + i).numFmt = formato(n); });
    for (let i = 1; i <= ultima; i++) Object.assign(riga.getCell(i), { border: bordo, fill: pieno(TOTALE), font: { name: "Arial", size: 10, bold: true, color: { argb: `FF${NAVY}` } },
      alignment: { vertical: "middle", horizontal: i < primo ? "left" : "center", shrinkToFit: true } });
  }
  const nota = s.rowCount + 2;
  s.mergeCells(nota, 1, nota, ultima);
  Object.assign(s.getCell(nota, 1), { value: f.legenda, font: { name: "Arial", size: 10, color: { argb: "FF5B6B7A" } }, alignment: { vertical: "top", wrapText: true } });
  s.getRow(nota).height = 32;
}

/** La stessa tabella per pdfmake, su una pagina A4 orizzontale larga `larghezza` punti. */
export function foglioPresenzePdf(f: FoglioPresenze, testata: Testata, larghezza: number): object[] {
  const dati = f.righe.length > 0;
  // Ogni colonna ha un margine di 0,8 per lato e una riga di 0,4. I giorni si prendono lo spazio che resta.
  const bordi = 2, persona = 98, totale = 25.5;
  const giorno = (larghezza - 1 - persona - bordi - f.colonne.length * (totale + bordi)) / f.giorni.length - bordi;
  const it = (v: number) => v.toLocaleString("it-IT", { maximumFractionDigits: 2 });
  const testa = (text: string, i: number) => ({ text, bold: true, fontSize: 5.2, color: "#FFFFFF", fillColor: `#${NAVY}`, alignment: i ? "center" : "left" });
  const spezza = (text: string) => ({ text, wordBreak: /\S{26}/.test(text) ? "break-all" : "normal" });
  const corpo: object[][] = [[testa("Persona", 0), ...f.giorni.map((g) => testa(`${g.numero}\n${g.settimana}`, 1)), ...f.colonne.map((c) => testa(c.label, 1))]];
  for (const r of f.righe) corpo.push([{ stack: [{ ...spezza(r.persona), bold: true }, ...(r.codice ? [{ ...spezza(r.codice), fontSize: 5.2, color: "#5B6B7A" }] : [])] },
    ...r.celle.map((c, i) => ({ text: c ? typeof c.testo === "number" ? it(c.testo) : c.testo.replace(" ", "\u00a0") : "", alignment: "center", bold: typeof c?.testo === "string",
      ...(typeof c?.testo === "string" && /[A-Z] /.test(c.testo) ? { fontSize: 5.2 } : {}),
      ...(c?.controlla ? { fillColor: `#${ARANCIO}` } : f.giorni[i].festivo ? { fillColor: `#${GRIGIO}` } : {}) })),
    ...f.colonne.map((c) => ({ text: r.totali[c.key] || sempre(c.key) ? it(r.totali[c.key] ?? 0) : "", alignment: "center", bold: true, fillColor: "#F4F7FA" }))]);
  if (dati) corpo.push([{ text: "Totale", bold: true, fillColor: `#${TOTALE}` }, 
    ...f.perGiorno.map((v) => ({ text: v ? it(v) : "", alignment: "center", bold: true, fillColor: `#${TOTALE}`, fontSize: 5 })),
    ...f.colonne.map((c) => ({ text: it(f.totali[c.key] ?? 0), alignment: "center", bold: true, fillColor: `#${TOTALE}` }))]);
  return [
    { text: titolo(testata), bold: true, fontSize: 15, color: `#${NAVY}`, margin: [0, 0, 0, 3] },
    { text: sotto(f, testata), fontSize: 8, color: "#5B6B7A", margin: [0, 0, 0, 6] },
    { fontSize: 6.2, table: { headerRows: 1, dontBreakRows: true, body: corpo, widths: [persona, ...f.giorni.map(() => giorno), ...f.colonne.map(() => totale)] },
      layout: { hLineWidth: () => 0.4, vLineWidth: () => 0.4, hLineColor: () => `#${BORDO}`, vLineColor: () => `#${BORDO}`, paddingLeft: () => 0.8, paddingRight: () => 0.8, paddingTop: () => 2.4, paddingBottom: () => 2.4 } },
    { text: f.legenda, fontSize: 7.5, color: "#5B6B7A", margin: [0, 6, 0, 0] },
  ];
}
