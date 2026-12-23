/**
 * Indirizzo a cui mandare gli avvisi dei webhook: una regola sola per il modulo e per il salvataggio.
 *
 * Deve dire le stesse cose del server (`_shared/globalWebhookDelivery.ts`), che rifiuta tutto ciò che non è
 * https su un indirizzo pubblico. Prima il modulo accettava http://localhost «per provare»: si salvava, e ogni
 * invio falliva, perché a spedire è il server e non il computer di chi scrive.
 */
export type IndirizzoWebhook = { ok: true; url: string } | { ok: false; message: string };

const RETI_PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[0-1])\./, /^192\.168\./, /^0\./];

export const ERRORI_INDIRIZZO_WEBHOOK = {
  vuoto: "Scrivi l'indirizzo a cui mandare l'avviso.",
  nonValido: "L'indirizzo non è valido: deve cominciare con https://",
  credenziali: "L'indirizzo non può contenere nome utente o password.",
  privato: "Gli indirizzi di reti private o locali non sono consentiti, per sicurezza.",
} as const;

export function controllaIndirizzoWebhook(grezzo: string): IndirizzoWebhook {
  const testo = grezzo.trim();
  if (!testo) return { ok: false, message: ERRORI_INDIRIZZO_WEBHOOK.vuoto };
  let url: URL;
  try {
    url = new URL(testo);
  } catch {
    return { ok: false, message: ERRORI_INDIRIZZO_WEBHOOK.nonValido };
  }
  if (url.username || url.password) return { ok: false, message: ERRORI_INDIRIZZO_WEBHOOK.credenziali };
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host === "[::1]"
    || host === "metadata.google.internal" || RETI_PRIVATE.some((rete) => rete.test(host))) {
    return { ok: false, message: ERRORI_INDIRIZZO_WEBHOOK.privato };
  }
  if (url.protocol !== "https:") return { ok: false, message: ERRORI_INDIRIZZO_WEBHOOK.nonValido };
  return { ok: true, url: url.toString() };
}
