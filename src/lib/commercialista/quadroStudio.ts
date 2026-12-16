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

export interface ScadenzaFiscale { data: string; titolo: string; tipo: "iva" | "lipe" }

const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];

/** Sabato e domenica slittano al lunedì. */
function feriale(anno: number, mese: number, giorno: number): string {
  const d = new Date(anno, mese, giorno);
  if (d.getDay() === 6) d.setDate(d.getDate() + 2);
  else if (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return giornoIso(d);
}

/**
 * Versamenti IVA e comunicazioni LIPE da oggi in avanti, dalla periodicità impostata in Fiscalità.
 * Date ordinarie: il 16, che ad agosto diventa il 20. Le proroghe di legge non ci sono.
 * Senza periodicità, o fuori dal regime ordinario, non si inventa niente: elenco vuoto.
 */
export function scadenzeFiscali(periodicita: string | null, regime: string | null, oggi = new Date(), giorni = 92): ScadenzaFiscale[] {
  if (regime !== "ordinario" || !["mensile", "trimestrale", "trimestrale_speciale"].includes(periodicita ?? "")) return [];
  const righe: ScadenzaFiscale[] = [];
  const il16 = (a: number, m: number) => feriale(a, m, m === 7 ? 20 : 16);
  for (const a of [oggi.getFullYear(), oggi.getFullYear() + 1]) {
    if (periodicita === "mensile") {
      for (let m = 0; m < 12; m++) righe.push({ data: il16(a, m), titolo: `IVA di ${MESI[(m + 11) % 12]}`, tipo: "iva" });
    } else {
      righe.push({ data: il16(a, 4), titolo: "IVA 1° trimestre", tipo: "iva" }, { data: il16(a, 7), titolo: "IVA 2° trimestre", tipo: "iva" },
        { data: il16(a, 10), titolo: "IVA 3° trimestre", tipo: "iva" },
        // Chi è trimestrale per natura versa il quarto a febbraio; gli altri col saldo annuale.
        periodicita === "trimestrale_speciale"
          ? { data: il16(a, 1), titolo: "IVA 4° trimestre", tipo: "iva" }
          : { data: il16(a, 2), titolo: "Saldo IVA annuale", tipo: "iva" });
    }
    righe.push({ data: feriale(a, 2, 0), titolo: "LIPE 4° trimestre", tipo: "lipe" }, { data: feriale(a, 4, 31), titolo: "LIPE 1° trimestre", tipo: "lipe" },
      { data: feriale(a, 8, 30), titolo: "LIPE 2° trimestre", tipo: "lipe" }, { data: feriale(a, 10, 30), titolo: "LIPE 3° trimestre", tipo: "lipe" });
    righe.push({ data: feriale(a, 11, 27), titolo: "Acconto IVA", tipo: "iva" });
  }
  const da = giornoIso(oggi), fino = new Date(oggi);
  fino.setDate(fino.getDate() + giorni);
  const a = giornoIso(fino);
  return righe.filter((r) => r.data >= da && r.data <= a).sort((x, y) => x.data.localeCompare(y.data));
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
