/**
 * L'oggetto e il messaggio dell'email con cui un documento va al cliente (30/11/2026).
 *
 * Gemello di `supabase/functions/_shared/emailDocumentoTesto.ts`: lì serve a comporre
 * l'email davvero, qui a mostrarla in Impostazioni → Fatturazione → «Email al cliente»
 * e a riempire la finestra d'invio. I due testi di serie devono restare uguali: lo
 * controlla `src/test/logic/emailDocumentoTesto.test.ts`.
 */

export interface SegnapostoDocumento {
  documento: string;
  numero: string;
  data: string;
  scadenza: string;
  totale: string;
  cliente: string;
  azienda: string;
}

export const OGGETTO_DI_SERIE = "{documento} N° {numero} — {azienda}";

export const MESSAGGIO_DI_SERIE =
  "in allegato trova la {documento_minuscolo} N° {numero} del {data}, per un importo di {totale}."
  + "\n\nRestiamo a disposizione per qualsiasi chiarimento.";

export const SEGNAPOSTO_EMAIL = [
  { chiave: "{cliente}", spiegazione: "il nome del cliente" },
  { chiave: "{documento}", spiegazione: "Fattura, Nota di credito, Proforma…" },
  { chiave: "{numero}", spiegazione: "il numero del documento" },
  { chiave: "{data}", spiegazione: "la data di emissione" },
  { chiave: "{scadenza}", spiegazione: "la data di scadenza, se c'è" },
  { chiave: "{totale}", spiegazione: "il totale da pagare" },
  { chiave: "{azienda}", spiegazione: "la ragione sociale della tua azienda" },
] as const;

/** Sostituisce i segnaposto; quelli che non si riconoscono restano scritti come sono. */
export function componiTestoEmail(modello: string, s: SegnapostoDocumento): string {
  const valori: Record<string, string> = {
    cliente: s.cliente,
    documento: s.documento,
    documento_minuscolo: s.documento.toLocaleLowerCase("it-IT"),
    numero: s.numero,
    data: s.data,
    scadenza: s.scadenza,
    totale: s.totale,
    azienda: s.azienda,
  };
  return modello.replace(/\{([a-z_]+)\}/gi, (intero, chiave: string) => {
    const valore = valori[chiave.toLowerCase()];
    return valore === undefined ? intero : valore;
  })
    .replace(/[ ,]*con scadenza\s*(?=[.,\n]|$)/gi, "")
    // Senza il nome dell'azienda l'oggetto finiva con un trattino vuoto.
    .replace(/\s+[—–-]\s*$/, "")
    .trim();
}

/** Il testo da mettere nella finestra d'invio: quello dell'azienda, se no quello di serie. */
export function testoPredefinito(
  dellAzienda: unknown,
  diSerie: string,
  s: SegnapostoDocumento,
): string {
  const azienda = String(dellAzienda ?? "").trim();
  return componiTestoEmail(azienda || diSerie, s);
}
