/** Letture del quadro dello studio: scadenze fiscali e cose da sistemare di ogni cliente. Modulo puro. */
import { giornoIso } from "@/lib/periodoReport";

export interface RigaQuadroStudio {
  company_id: string;
  emesse: number; emesse_imponibile: number; emesse_iva: number; emesse_imponibile_prec: number;
  ricevute: number; ricevute_imponibile: number; ricevute_iva: number;
  bozze: number; scartate: number; da_contabilizzare: number; possibili_doppioni: number;
  incassi_scaduti: number; pagamenti_scaduti: number;
  iva_periodicita: string | null; iva_regime: string | null;
}

export interface ScadenzaFiscale {
  data: string; titolo: string; tipo: "iva" | "lipe";
  /** Il periodo a cui si riferisce («2026-11», «2026-T1», «2025-annuale», «2026-acconto»): identifica l'adempimento anche se la data slitta. */
  periodo: string;
}

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** Domenica di Pasqua (calendario gregoriano, algoritmo di Meeus): mese 0-11 e giorno. */
function pasqua(anno: number): [number, number] {
  const a = anno % 19, b = Math.floor(anno / 100), c = anno % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mese = Math.floor((h + l - 7 * m + 114) / 31), giorno = ((h + l - 7 * m + 114) % 31) + 1;
  return [mese - 1, giorno];
}

const FESTE_FISSE = ["01-01", "01-06", "04-25", "05-01", "06-02", "08-15", "11-01", "12-08", "12-25", "12-26"];
/** Festa nazionale: le fisse, e il lunedì dell'Angelo. Le feste patronali non spostano le scadenze fiscali. */
export function festivo(d: Date): boolean {
  const mmgg = `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (FESTE_FISSE.includes(mmgg)) return true;
  const [m, g] = pasqua(d.getFullYear()), lunedi = new Date(d.getFullYear(), m, g + 1);
  return d.getMonth() === lunedi.getMonth() && d.getDate() === lunedi.getDate();
}

/** Una scadenza che cade di sabato, di domenica o in un giorno festivo slitta al primo giorno lavorativo dopo. */
export function feriale(anno: number, mese: number, giorno: number): string {
  const d = new Date(anno, mese, giorno);
  while (d.getDay() === 6 || d.getDay() === 0 || festivo(d)) d.setDate(d.getDate() + 1);
  return giornoIso(d);
}

/**
 * Versamenti IVA e comunicazioni LIPE tra due giorni compresi, dalla periodicità impostata in Fiscalità.
 * Date ordinarie: il 16, che ad agosto diventa il 20. Le proroghe di legge non ci sono.
 * Senza periodicità, o fuori dal regime ordinario, non si inventa niente: elenco vuoto.
 */
export function calendarioFiscale(periodicita: string | null, regime: string | null, da: string, a: string): ScadenzaFiscale[] {
  if (regime !== "ordinario" || !["mensile", "trimestrale", "trimestrale_speciale"].includes(periodicita ?? "")) return [];
  const righe: ScadenzaFiscale[] = [];
  const il16 = (y: number, m: number) => feriale(y, m, m === 7 ? 20 : 16);
  // Gennaio dell'anno dopo porta ancora scadenze dell'anno prima: si parte un anno indietro e si filtra in fondo.
  for (let y = Number(da.slice(0, 4)); y <= Number(a.slice(0, 4)); y++) {
    if (periodicita === "mensile") {
      for (let m = 0; m < 12; m++) {
        const mese = (m + 11) % 12, anno = m === 0 ? y - 1 : y;
        righe.push({ data: il16(y, m), titolo: `IVA di ${MESI[mese]}`, tipo: "iva", periodo: `${anno}-${String(mese + 1).padStart(2, "0")}` });
      }
    } else {
      righe.push({ data: il16(y, 4), titolo: "IVA 1° trimestre", tipo: "iva", periodo: `${y}-T1` }, { data: il16(y, 7), titolo: "IVA 2° trimestre", tipo: "iva", periodo: `${y}-T2` },
        { data: il16(y, 10), titolo: "IVA 3° trimestre", tipo: "iva", periodo: `${y}-T3` },
        // Chi è trimestrale per natura versa il quarto a febbraio; gli altri col saldo annuale.
        periodicita === "trimestrale_speciale"
          ? { data: il16(y, 1), titolo: "IVA 4° trimestre", tipo: "iva", periodo: `${y - 1}-T4` }
          : { data: il16(y, 2), titolo: "Saldo IVA annuale", tipo: "iva", periodo: `${y - 1}-annuale` });
    }
    righe.push({ data: feriale(y, 2, 0), titolo: "LIPE 4° trimestre", tipo: "lipe", periodo: `${y - 1}-T4` }, { data: feriale(y, 4, 31), titolo: "LIPE 1° trimestre", tipo: "lipe", periodo: `${y}-T1` },
      { data: feriale(y, 8, 30), titolo: "LIPE 2° trimestre", tipo: "lipe", periodo: `${y}-T2` }, { data: feriale(y, 10, 30), titolo: "LIPE 3° trimestre", tipo: "lipe", periodo: `${y}-T3` });
    righe.push({ data: feriale(y, 11, 27), titolo: "Acconto IVA", tipo: "iva", periodo: `${y}-acconto` });
  }
  return righe.filter((r) => r.data >= da && r.data <= a).sort((x, y) => x.data.localeCompare(y.data));
}

/** Le scadenze da oggi in avanti. */
export function scadenzeFiscali(periodicita: string | null, regime: string | null, oggi = new Date(), giorni = 92): ScadenzaFiscale[] {
  const fino = new Date(oggi);
  fino.setDate(fino.getDate() + giorni);
  return calendarioFiscale(periodicita, regime, giornoIso(oggi), giornoIso(fino));
}

export interface Segnale { testo: string; grave: boolean; pagina: string }

/** Cosa c'è da sistemare, dalla più urgente; `pagina` è dove si sistema dentro l'azienda. */
export function segnaliStudio(r: RigaQuadroStudio): Segnale[] {
  const n = (q: number, uno: string, tanti: string) => `${q} ${q === 1 ? uno : tanti}`;
  const out: Segnale[] = [];
  if (r.scartate > 0) out.push({ testo: n(r.scartate, "fattura scartata dallo SdI", "fatture scartate dallo SdI"), grave: true, pagina: "/azienda/documenti?sdi=scartata" });
  if (r.possibili_doppioni > 0) out.push({ testo: n(r.possibili_doppioni, "possibile doppione: totali da verificare", "possibili doppioni: totali da verificare"), grave: true, pagina: "/azienda/documenti" });
  if (!r.iva_periodicita) out.push({ testo: "periodicità IVA da impostare", grave: false, pagina: "/azienda/documenti?tab=fiscalita" });
  if (r.da_contabilizzare > 0) out.push({ testo: n(r.da_contabilizzare, "ricevuta da contabilizzare", "ricevute da contabilizzare"), grave: false, pagina: "/azienda/documenti/fatture-ricevute?filtro=da_contabilizzare" });
  if (r.bozze > 0) out.push({ testo: n(r.bozze, "fattura in bozza", "fatture in bozza"), grave: false, pagina: "/azienda/documenti?stato=bozza" });
  return out;
}
