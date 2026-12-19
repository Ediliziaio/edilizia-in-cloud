/**
 * Quando un'email del Lead Scraper è abbastanza sicura da finire nel CRM, e
 * quindi da «Arruola in sequenza».
 *
 * - found: letta sul sito, data da un provider, scritta da una persona (CSV, scheda);
 * - verified: passata dalla verifica di consegna;
 * - pec: vera, ma l'Outreach le salta da sé.
 *
 * Non bastano guessed (nome.cognome@dominio, mai vista) né verified_mx: il
 * dominio riceve posta, ma la casella può non esistere. Erano le email che
 * facevano rimbalzare gli invii.
 */
const AFFIDABILI = new Set(["found", "verified", "pec"]);

export function emailAffidabile(stato: string | null | undefined): boolean {
  return AFFIDABILI.has(String(stato ?? ""));
}
