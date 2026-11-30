import { numeroDocumento } from "./numeri.ts";

type Dati = Record<string, unknown>;
const obj = (v: unknown): Dati => v && typeof v === "object" && !Array.isArray(v) ? v as Dati : {};

/** Numeri utilizzabili da database e moduli: un valore assente non diventa mai zero. */
export function normalizzaNumeriFattura(d: Dati): Dati {
  return {
    ...d,
    imponibile_totale: numeroDocumento(d.imponibile_totale, true),
    iva_totale: numeroDocumento(d.iva_totale, true),
    totale_documento: numeroDocumento(d.totale_documento, true),
    righe: (Array.isArray(d.righe) ? d.righe : []).map(v => {
      const r = obj(v);
      return { ...r, quantita: numeroDocumento(r.quantita), prezzo_unit: numeroDocumento(r.prezzo_unit, true),
        totale_riga: numeroDocumento(r.totale_riga, true), iva_pct: numeroDocumento(r.iva_pct),
        ...(Object.hasOwn(r, "importo") ? { importo: numeroDocumento(r.importo, true) } : {}),
        ...(Object.hasOwn(r, "prezzo_unitario") ? { prezzo_unitario: numeroDocumento(r.prezzo_unitario, true) } : {}),
        ...(Object.hasOwn(r, "iva_percentuale") ? { iva_percentuale: numeroDocumento(r.iva_percentuale) } : {}),
      };
    }),
    riepilogo_iva: (Array.isArray(d.riepilogo_iva) ? d.riepilogo_iva : []).map(v => {
      const r = obj(v);
      return { ...r, aliquota: numeroDocumento(r.aliquota), imponibile: numeroDocumento(r.imponibile, true), imposta: numeroDocumento(r.imposta, true) };
    }),
  };
}
