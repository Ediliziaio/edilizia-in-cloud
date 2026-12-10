/**
 * 29/11/2026 — Il foglio Excel che la ditta compila per la richiesta d'offerta al subappaltatore.
 * Lo mandiamo insieme al PDF; torna coi prezzi e lo rilegge `importaOffertaExcel.ts`, che ritrova le
 * voci dalla colonna `Rif.` (= id della riga della richiesta). Le intestazioni sono il contratto fra
 * i due pezzi: cambiarle senza cambiare il lettore rompe `src/test/logic/richiestaOffertaGiro.test.ts`.
 */
import { testoComprende } from "./contrattoSubappaltoHtml";
import { riferimentoRichiestaSubappalto } from "./richiestaOffertaPdf";
import { dataIt, type AziendaDocumento } from "../documentiOperativi/modello";
import type { RichiestaDaLavorazioni } from "./richiesteDaLavorazioni";

/** Le intestazioni della tabella, nell'ordine: è il contratto con chi rilegge il file. */
export const INTESTAZIONI_OFFERTA: readonly string[] = [
  "Rif.", "Fase", "Lavorazione", "Comprende", "Quantità", "U.M.", "Prezzo unitario €", "Importo €", "Note della ditta",
];

const COL_QUANTITA = 5;
const COL_PREZZO = 7;
const COL_IMPORTO = 8;
const COL_NOTE = 9;
const FORMATO_QUANTITA = "#,##0.000";
const FORMATO_EURO = "#,##0.00";
/** Il prezzo si mostra come la ditta lo scrive: con «#,##0.00» una formula (=1000/120) sembrava tonda. */
const FORMATO_PREZZO = "#,##0.00##";

export function nomeFoglioRichiesta(dati: RichiestaDaLavorazioni) {
  const codice = String(dati.commessa ?? "").replace(/[^\w-]+/g, "-");
  return `richiesta-offerta-${[codice, riferimentoRichiestaSubappalto(dati.id)].filter(Boolean).join("-")}-da-compilare.xlsx`;
}

/**
 * Il foglio da compilare dalla ditta. La tabella ha l'intestazione sulla riga `INTESTAZIONI_OFFERTA`
 * (cercala per testo, non per numero di riga), una riga per voce con `Rif.` = id della riga,
 * e in fondo la riga «Totale».
 */
export async function libroFoglioRichiesta(dati: RichiestaDaLavorazioni, azienda: AziendaDocumento) {
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  libro.creator = azienda.name;
  libro.created = new Date();

  const foglio = libro.addWorksheet("Offerta");
  const testata = [
    [azienda.name],
    [`Richiesta d'offerta ${riferimentoRichiestaSubappalto(dati.id)}`],
    dati.commessa ? [`Commessa: ${dati.commessa}`] : null,
    dati.luogo ? [`Luogo: ${dati.luogo}`] : null,
    dati.scadenza ? [`Rispondere entro il ${dataIt(dati.scadenza)}`] : null,
    ["Compila solo le colonne Prezzo unitario e Note"],
  ].filter((r): r is string[] => !!r);
  testata.forEach((r, i) => {
    const cella = foglio.addRow(r).getCell(1);
    cella.font = { bold: i < 2, size: i === 0 ? 14 : 11 };
  });
  foglio.addRow([]);

  const rigaIntestazione = testata.length + 2;
  const intestazione = foglio.addRow([...INTESTAZIONI_OFFERTA]);
  intestazione.eachCell((c) => {
    c.font = { bold: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE5E7EB" } };
    c.alignment = { vertical: "middle", wrapText: true };
    c.border = { bottom: { style: "thin" } };
  });

  for (const riga of dati.righe) {
    const n = foglio.rowCount + 1;
    const sotto = riga.sottofase && riga.sottofase !== riga.descrizione ? `${riga.sottofase}\n` : "";
    const r = foglio.addRow([
      riga.id, riga.fase, `${sotto}${riga.descrizione}`, testoComprende(riga.comprende),
      Number(riga.quantita), riga.unita ?? "", null,
      { formula: `IF(N(G${n})=0,0,E${n}*G${n})`, result: 0 }, null,
    ]);
    r.getCell(COL_QUANTITA).numFmt = FORMATO_QUANTITA;
    r.getCell(COL_PREZZO).numFmt = FORMATO_PREZZO;
    r.getCell(COL_IMPORTO).numFmt = FORMATO_EURO;
    r.alignment = { vertical: "top", wrapText: true };
    for (const c of [COL_PREZZO, COL_NOTE]) {
      r.getCell(c).protection = { locked: false };
      r.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF9DB" } };
    }
  }

  const prima = rigaIntestazione + 1;
  const ultima = foglio.rowCount;
  const totale = foglio.addRow(["", "", "Totale", "", "", "", "", { formula: `SUM(H${prima}:H${ultima})`, result: 0 }, ""]);
  totale.eachCell((c) => { c.font = { bold: true }; c.border = { top: { style: "thin" } }; });
  totale.getCell(COL_IMPORTO).numFmt = FORMATO_EURO;

  [14, 22, 50, 18, 12, 8, 16, 16, 36].forEach((w, i) => { foglio.getColumn(i + 1).width = w; });
  foglio.views = [{ state: "frozen", ySplit: rigaIntestazione }];
  if (dati.righe.length) foglio.autoFilter = { from: { row: rigaIntestazione, column: 1 }, to: { row: ultima, column: INTESTAZIONI_OFFERTA.length } };
  await foglio.protect("", { selectLockedCells: true, selectUnlockedCells: true, autoFilter: true, sort: true });

  const istruzioni = libro.addWorksheet("Istruzioni");
  istruzioni.getColumn(1).width = 100;
  [
    `Richiesta d'offerta ${riferimentoRichiestaSubappalto(dati.id)}`,
    "",
    "Come compilare il foglio «Offerta»:",
    "1. Scrivi il prezzo unitario di ogni lavorazione nella colonna «Prezzo unitario €» (celle in giallo).",
    "2. I prezzi sono unitari e IVA esclusa, al centesimo: se usi una formula, arrotondala a 2 decimali.",
    "3. La colonna «Importo €» si calcola da sola (quantità × prezzo): non va scritta.",
    "4. Se vuoi aggiungere un commento a una voce, usa la colonna «Note della ditta».",
    "5. Non modificare la colonna «Rif.» e non cambiare righe, colonne o quantità: altrimenti il file non si rilegge.",
    "6. Rimanda il file in formato Excel (.xlsx), senza convertirlo in PDF o in altro formato.",
  ].forEach((t, i) => {
    const c = istruzioni.addRow([t]).getCell(1);
    c.alignment = { wrapText: true, vertical: "top" };
    if (i === 0 || i === 2) c.font = { bold: true };
  });
  return libro;
}

export async function fileFoglioRichiesta(dati: RichiestaDaLavorazioni, azienda: AziendaDocumento) {
  const libro = await libroFoglioRichiesta(dati, azienda);
  const buffer = await libro.xlsx.writeBuffer();
  return new File([buffer], nomeFoglioRichiesta(dati), {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export async function scaricaFoglioRichiesta(dati: RichiestaDaLavorazioni, azienda: AziendaDocumento) {
  const { scaricaBlob } = await import("@/components/orders/generali/vendita/scarica");
  const file = await fileFoglioRichiesta(dati, azienda);
  scaricaBlob(file, file.name);
}
