/**
 * Il registro F24 da stampare e da esportare, 30/11/2026.
 *
 * Nella parte IVA (Fiscalità e vista IVA della Contabilità generale) i registri IVA, la
 * liquidazione contabile e la liquidazione periodica escono dalla pagina — stampa, PDF, CSV.
 * Il Registro F24 no: si vedeva solo a video, e chi porta i versamenti allo studio doveva
 * ricopiarli. Qui il foglio A4 con la stessa testata degli altri documenti contabili e il
 * CSV all'italiana.
 *
 * Esce quello che si vede: se i filtri della pagina sono attivi, il foglio lo dice nel
 * sottotitolo, così non sembra l'elenco completo del periodo.
 */
import { htmlDocumentoContabile, type AziendaIntestazione } from "./documentoContabile";
import { neutralizeCsvFormula } from "@/lib/csvExport";

/** Una registrazione del registro F24 (`f24_entries`), come la legge la pagina. */
export interface RigaRegistroF24 {
  tributo_code: string;
  tributo_descrizione?: string | null;
  importo: number | null;
  mese: number | null;
  data_scadenza?: string | null;
  data_pagamento?: string | null;
  stato: "da_pagare" | "pagato" | "annullato";
  origine_prima_nota?: string | null;
  note?: string | null;
}

const MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno",
  "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

/** Il mese a cui si riferisce un codice IVA (lo stesso di private.f24_mese_del_tributo); null se vale per qualunque mese. */
export function meseDelTributo(codice: string): number | null {
  const n = Number(codice);
  if (n >= 6001 && n <= 6012) return n - 6000;
  if (n >= 6031 && n <= 6034) return (n - 6030) * 3;
  return n === 6013 || n === 6035 ? 12 : null;
}

/** L'F24 nato da una liquidazione IVA porta nella nota il codice della liquidazione: serve al programma, non a chi legge. */
const LIQUIDAZIONE = /\s*\[LIQ:[0-9a-f-]{36}\]/i;
export const daLiquidazioneIva = (f: { note?: string | null }): boolean => LIQUIDAZIONE.test(f.note ?? "");
export const notaF24 = (note: string | null | undefined): string => (note ?? "").replace(LIQUIDAZIONE, "").trim();
/** Pagato registrando il movimento in Prima nota o dalla banca: si corregge da lì (vedi private.f24_segue_prima_nota). */
export const pagatoInPrimaNota = (f: Pick<RigaRegistroF24, "stato" | "note" | "origine_prima_nota">): boolean =>
  f.stato === "pagato" && (!!f.origine_prima_nota || /Pagato in Prima nota il [0-9/]{10}$/.test(f.note ?? ""));

const euro = (n: number): string =>
  new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", useGrouping: "always" } as Intl.NumberFormatOptions).format(n);
const cent = (n: number | null | undefined) => Math.round((Number(n) || 0) * 100);

/** «31/03/2026», o il trattino quando la data non c'è: sul foglio una cella vuota non si capisce. */
export const dataIt = (d: string | null | undefined): string => {
  if (!d) return "—";
  const [a, m, g] = d.slice(0, 10).split("-");
  return a && m && g ? `${g}/${m}/${a}` : "—";
};

export const meseF24 = (m: number | null | undefined): string => (m && m >= 1 && m <= 12 ? MESI[m - 1] : "—");

export const statoF24 = (s: RigaRegistroF24["stato"]): string =>
  s === "pagato" ? "Pagamento dichiarato" : s === "annullato" ? "Annullata" : "Da pagare";

/** Un importo che non è un numero valido non diventa zero: il foglio lo dice. */
const importoF24 = (n: number | null | undefined): string =>
  n === null || n === undefined || !Number.isFinite(Number(n)) ? "Da verificare" : euro(Number(n));

export function totaliRegistroF24(righe: readonly RigaRegistroF24[]) {
  const somma = (filtro: (r: RigaRegistroF24) => boolean) =>
    righe.filter(filtro).reduce((t, r) => t + cent(r.importo), 0) / 100;
  return {
    registrazioni: righe.length,
    daPagare: somma((r) => r.stato === "da_pagare"),
    pagato: somma((r) => r.stato === "pagato"),
    annullato: somma((r) => r.stato === "annullato"),
  };
}

export function htmlRegistroF24(d: {
  azienda: AziendaIntestazione;
  /** «Anno 2026», «Marzo 2026», «1° trimestre 2026»: lo decide il filtro del periodo. */
  periodo: string;
  righe: readonly RigaRegistroF24[];
  /** Vero quando l'elenco è filtrato: va detto sul foglio. */
  filtrato?: boolean;
}): string {
  const t = totaliRegistroF24(d.righe);
  return htmlDocumentoContabile<RigaRegistroF24>({
    titolo: "Registro F24",
    periodo: d.periodo,
    sottotitolo: [
      "Versamenti registrati nel gestionale: non sono deleghe trasmesse all'Agenzia, né quietanze di pagamento.",
      d.filtrato ? "Elenco filtrato: non comprende tutte le registrazioni del periodo." : "",
    ].filter(Boolean).join(" "),
    azienda: d.azienda,
    orientamento: "orizzontale",
    riepilogo: [
      { etichetta: "Registrazioni", valore: String(t.registrazioni) },
      { etichetta: "Da pagare", valore: euro(t.daPagare) },
      { etichetta: "Pagamento dichiarato", valore: euro(t.pagato) },
    ],
    colonne: [
      { intestazione: "Codice", valore: (r) => r.tributo_code, compatta: true, larghezza: "8%" },
      { intestazione: "Tributo", valore: (r) => String(r.tributo_descrizione ?? ""), larghezza: "30%" },
      { intestazione: "Mese", valore: (r) => meseF24(r.mese), compatta: true, larghezza: "9%" },
      { intestazione: "Scadenza", valore: (r) => dataIt(r.data_scadenza), compatta: true, larghezza: "10%" },
      { intestazione: "Importo", valore: (r) => importoF24(r.importo), allinea: "destra", compatta: true, larghezza: "12%" },
      { intestazione: "Stato", valore: (r) => statoF24(r.stato), larghezza: "14%" },
      { intestazione: "Pagato il", valore: (r) => dataIt(r.data_pagamento), compatta: true, larghezza: "10%" },
      { intestazione: "Riferimento", valore: (r) => notaF24(r.note), larghezza: "17%" },
    ],
    righe: d.righe,
    totali: [
      { etichetta: "Pagamento dichiarato", valore: euro(t.pagato) },
      { etichetta: "Totale da pagare", valore: euro(t.daPagare), forte: true },
    ],
    vuoto: "Nessun F24 registrato nel periodo.",
  });
}

/** Una cella CSV: separatore «;», decimali con la virgola, testo fra virgolette se serve. */
const cella = (v: string | number | null | undefined): string => {
  if (v === null || v === undefined) return "";
  const testo = typeof v === "number" ? v.toFixed(2).replace(".", ",") : neutralizeCsvFormula(String(v));
  return /[";\n\r]/.test(testo) ? `"${testo.replace(/"/g, '""')}"` : testo;
};

export function csvRegistroF24(righe: readonly RigaRegistroF24[]): string {
  return [
    ["Codice tributo", "Tributo", "Mese", "Scadenza", "Importo", "Stato", "Pagato il", "Riferimento"].join(";"),
    ...righe.map((r) => [r.tributo_code, r.tributo_descrizione ?? "", meseF24(r.mese), dataIt(r.data_scadenza),
      Number.isFinite(Number(r.importo)) ? Number(r.importo) : "", statoF24(r.stato), dataIt(r.data_pagamento), notaF24(r.note)]
      .map(cella).join(";")),
  ].join("\r\n");
}

/** Le righe per il foglio Excel: importi e date come dati, non come testo da ribattere. */
export function righeExcelRegistroF24(righe: readonly RigaRegistroF24[]) {
  return righe.map((r) => ({
    codice: r.tributo_code,
    tributo: r.tributo_descrizione ?? "",
    mese: meseF24(r.mese),
    scadenza: dataIt(r.data_scadenza),
    importo: Number.isFinite(Number(r.importo)) ? Number(r.importo) : null,
    stato: statoF24(r.stato),
    pagato: dataIt(r.data_pagamento),
    riferimento: notaF24(r.note),
  }));
}

export const COLONNE_EXCEL_REGISTRO_F24 = [
  { header: "Codice tributo", key: "codice", width: 14 },
  { header: "Tributo", key: "tributo", width: 46 },
  { header: "Mese", key: "mese", width: 12 },
  { header: "Scadenza", key: "scadenza", width: 13 },
  { header: "Importo", key: "importo", type: "number" as const, width: 15 },
  { header: "Stato", key: "stato", width: 22 },
  { header: "Pagato il", key: "pagato", width: 13 },
  { header: "Riferimento", key: "riferimento", width: 40 },
];
