/**
 * L'oggetto e il messaggio con cui un documento parte al cliente (30/11/2026).
 *
 * Il titolare vuole «un bel messaggio standard», modificabile nelle impostazioni della
 * fatturazione. Qui ci sono il testo di serie e la sostituzione dei segnaposto; i testi
 * dell'azienda stanno su `anagrafica_azienda.email_oggetto_default` e
 * `email_messaggio_default`, e vincono su quelli di serie. Quello che chi spedisce
 * scrive a mano nella finestra d'invio vince su tutto.
 *
 * Modulo puro: lo usano le edge dell'invio e lo prova il test.
 */

export interface SegnapostoDocumento {
  /** «Fattura», «Nota di credito», … */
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

/** I segnaposto riconosciuti, per l'aiuto che si mostra in Impostazioni. */
export const SEGNAPOSTO_EMAIL = [
  { chiave: "{cliente}", spiegazione: "il nome del cliente" },
  { chiave: "{documento}", spiegazione: "Fattura, Nota di credito, Proforma…" },
  { chiave: "{numero}", spiegazione: "il numero del documento" },
  { chiave: "{data}", spiegazione: "la data di emissione" },
  { chiave: "{scadenza}", spiegazione: "la data di scadenza, se c'è" },
  { chiave: "{totale}", spiegazione: "il totale da pagare" },
  { chiave: "{azienda}", spiegazione: "la ragione sociale della tua azienda" },
] as const;

/**
 * Sostituisce i segnaposto. Quelli che non si riconoscono restano come sono: meglio
 * vedere «{pippo}» nel testo che perderlo di nascosto. `{documento_minuscolo}` serve
 * per scriverlo dentro una frase («in allegato trova la fattura»).
 */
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
    // Una scadenza che non c'è lascerebbe frasi monche: si ripulisce la frase vuota.
    .replace(/[ ,]*con scadenza\s*(?=[.,\n]|$)/gi, "")
    // Senza il nome dell'azienda l'oggetto finiva con un trattino vuoto.
    .replace(/\s+[—–-]\s*$/, "")
    .trim();
}

/** L'oggetto dell'email: quello scritto a mano, poi quello dell'azienda, poi quello di serie. */
export function oggettoEmail(aMano: unknown, dellAzienda: unknown, s: SegnapostoDocumento): string {
  const mano = String(aMano ?? "").trim();
  if (mano) return mano;
  const azienda = String(dellAzienda ?? "").trim();
  return componiTestoEmail(azienda || OGGETTO_DI_SERIE, s);
}

/** Il messaggio dell'email, con la stessa regola. Vuoto = il testo di serie del modello email. */
export function messaggioEmail(aMano: unknown, dellAzienda: unknown, s: SegnapostoDocumento): string {
  const mano = String(aMano ?? "").trim();
  if (mano) return mano;
  const azienda = String(dellAzienda ?? "").trim();
  return componiTestoEmail(azienda || MESSAGGIO_DI_SERIE, s);
}
