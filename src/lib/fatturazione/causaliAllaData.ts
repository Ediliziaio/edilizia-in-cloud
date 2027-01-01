import { giornoOperazione } from "../../../shared/fiscale/riferimentiNormativiIva";
import { causaleIvaVendita, causaleReverseCharge, causaleSplitPayment } from "../orders/generali/fatture";
import { CLAUSOLE_FATTURA, testoClausolaAllaData } from "./clausoleFattura";
import { fraseValoreBeniSignificativi } from "./beniSignificativi";

/** Ricalcola solo le frasi standard riconoscibili per intero. Mai sostituzioni
 * di articoli nel testo libero o nei riferimenti alle fatture originarie. */
export function causaliAllaData(causali: unknown[], da: string | undefined, a: string): unknown[] {
  if (!da || !giornoOperazione(da) || !giornoOperazione(a) || da === a) return causali;
  const modelli: Array<(data: string) => string> = [
    causaleReverseCharge, causaleSplitPayment,
    ...(["4", "10", "esente"] as const).map(iva => (data: string) => causaleIvaVendita(iva, data)),
    ...CLAUSOLE_FATTURA.filter(c => c.norma).map(c => (data: string) => testoClausolaAllaData(c, data)),
  ];
  return causali.map(testo => {
    if (typeof testo !== "string") return testo;
    const modello = modelli.find(genera => genera(da) === testo);
    if (modello) return modello(a);
    const importo = testo.match(/valore complessivo dei beni significativi è pari a € ([\d.]+,\d{2})$/);
    if (importo) {
      const valore = Number(importo[1].replaceAll(".", "").replace(",", "."));
      if (Number.isFinite(valore) && fraseValoreBeniSignificativi(valore, da) === testo) {
        return fraseValoreBeniSignificativi(valore, a);
      }
    }
    return testo;
  });
}
