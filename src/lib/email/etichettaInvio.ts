/**
 * Il nome leggibile di un invio registrato in `email_delivery_log`.
 *
 * Nelle schede di contatti e clienti la riga dice che cosa abbiamo mandato, non il
 * nome tecnico del modello: «Preventivo da firmare», non `quote_signature`. Chi non
 * è in elenco prende il nome ripulito (underscore via, prima lettera maiuscola), così
 * un modello nuovo compare lo stesso invece di sparire.
 */
const NOMI: Record<string, string> = {
  quote_signature: "Preventivo da firmare",
  fea_otp: "Codice di firma",
  fea_firma_completata: "Documento firmato",
  fea_firma_avvenuta_azienda: "Firma avvenuta",
  fea_richiesta_firma: "Documento da firmare",
  documento_send: "Documento",
  invoice_send: "Fattura",
  scadenza_sollecito: "Sollecito di pagamento",
  automation_send: "Automazione",
  appuntamento_conferma: "Conferma appuntamento",
  appuntamento_cliente_conferma: "Conferma appuntamento",
  appuntamento_promemoria_1h: "Promemoria appuntamento",
  appuntamento_promemoria_24h: "Promemoria appuntamento",
  appuntamento_cliente_promemoria: "Promemoria appuntamento",
  appuntamento_spostato: "Appuntamento spostato",
  appuntamento_cliente_spostamento: "Appuntamento spostato",
  public_booking_conferma: "Prenotazione confermata",
  commesse_generali_avvisi: "Avviso sulla commessa",
  portal_invite: "Invito al portale",
};

export function etichettaInvio(tipo: string | null | undefined): string {
  const chiave = (tipo ?? "").trim();
  if (!chiave) return "Email";
  if (NOMI[chiave]) return NOMI[chiave];
  const pulito = chiave.replace(/_/g, " ").trim();
  return pulito ? pulito.charAt(0).toUpperCase() + pulito.slice(1) : "Email";
}

/**
 * L'esito dell'invio in una parola, per il badge della riga.
 *
 * «Aperta» non è un dettaglio tecnico: dice che il cliente il preventivo l'ha
 * guardato, ed è la cosa che chi vende cerca nella riga. Per questo ha un rilievo
 * suo, mentre «Inviata» resta in sordina.
 */
export function esitoInvio(invio: {
  stato?: string | null;
  consegnata_il?: string | null;
  aperta_il?: string | null;
}): { testo: string; grave: boolean; rilievo: "aperta" | "normale" | "grave" } {
  if (invio.aperta_il) return { testo: "Aperta", grave: false, rilievo: "aperta" };
  if (invio.consegnata_il) return { testo: "Consegnata", grave: false, rilievo: "normale" };
  switch (invio.stato) {
    case "bounced":
      return { testo: "Respinta", grave: true, rilievo: "grave" };
    case "failed":
      return { testo: "Non partita", grave: true, rilievo: "grave" };
    case "complained":
      return { testo: "Segnalata come spam", grave: true, rilievo: "grave" };
    default:
      return { testo: "Inviata", grave: false, rilievo: "normale" };
  }
}

/** Dove porta la riga: il documento, il preventivo o la commessa che l'email riguarda. */
export function percorsoCollegamento(
  collegamento: string | null | undefined,
  id: string | null | undefined,
): { percorso: string; testo: string } | null {
  if (!collegamento || !id) return null;
  switch (collegamento) {
    case "documento":
      return { percorso: `/azienda/documenti/${id}/dettaglio`, testo: "Apri il documento" };
    case "fattura_importata":
      return { percorso: `/azienda/documenti/importata/${id}`, testo: "Apri la fattura" };
    case "preventivo":
      return { percorso: `/azienda/marketing/preventivi/${id}`, testo: "Apri il preventivo" };
    case "commessa":
      return { percorso: `/azienda/ordini/${id}`, testo: "Apri la commessa" };
    default:
      return null;
  }
}
