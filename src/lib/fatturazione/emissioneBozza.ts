/** Tipi che nascono senza numero nel motore nativo (documento_crea). */
export const TIPI_BOZZA_SENZA_NUMERO = [
  "fattura", "fattura_pa", "nota_credito", "nota_debito", "autofattura", "fattura_riepilogativa",
  "reverse_charge_interno", "integrazione_servizi_estero", "integrazione_beni_ue", "integrazione_beni_extra_ue",
];

export const haSegnapostoBozza = (numero?: string | null) => (numero ?? "").startsWith("Bozza ");

interface DocumentoInEmissione {
  tipo?: string | null;
  stato?: string | null;
  numero?: string | null;
}

export function emissioneConDataOdierna(doc: DocumentoInEmissione) {
  return doc.stato === "bozza" && TIPI_BOZZA_SENZA_NUMERO.includes(doc.tipo ?? "") && haSegnapostoBozza(doc.numero);
}

/** Documenti che allo SDI non vanno: parlarne nella conferma confonde. */
const TIPI_SENZA_SDI = ["ddt", "proforma", "preventivo"];

export function avvisoEmissione(doc: DocumentoInEmissione) {
  if (TIPI_SENZA_SDI.includes(doc.tipo ?? "")) return "Il numero e la data già presenti saranno mantenuti e verificati.";
  return emissioneConDataOdierna(doc)
    ? "Il numero definitivo (progressivo) sarà assegnato adesso; la data è quella qui sotto, oggi se non la cambi. Scadenze e importi restano invariati. L'invio allo SDI è il passaggio successivo."
    : "Il numero e la data già presenti saranno mantenuti e verificati. L'invio allo SDI è il passaggio successivo.";
}
