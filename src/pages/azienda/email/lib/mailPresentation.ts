/** Only display text is repaired. Keep the original message intact. */
export function cleanMailText(raw: string): string {
  return raw.slice(0,4000)
    .replace(/(?:[\w-]+:\s*)?data:[\w.+/-]+;base64,[\w+/=]*/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style>|$)/gi, " ")
    .replace(/(?:[.#][\w-]+|@media|body|table|td)[^{}]{0,80}\{[^{}]*(?:\}|$)/gi," ")
    .replace(/â\u0080[\u0093\u0094]|â€“|â€”/g,"–")
    .replace(/â\u0080\u0099|â€™/g,"’")
    .replace(/Ã[²¨©\u00a0¹¬]/g, s=>String.fromCharCode(s.charCodeAt(1)+64))
    .replace(/\s+/g," ").trim();
}

export function mailNextStep(subject:string, body:string) {
  const text = cleanMailText(subject+" "+body.split(/(?:^|\n)(?:>|Il .+ ha scritto:|On .+ wrote:|Da: )/i)[0]).toLowerCase();
  if (/disiscriv|newsletter|no.reply/.test(text)) return null;
  if (/annull|non conferm|contestazione|reclamo|guasto|difetto/.test(text))
    return "Verifica la segnalazione e la commessa prima di aprire un ticket.";
  if (/conferm[ai].{0,25}ordine|ordine confermato/.test(text))
    return "Confronta quantità, prezzi e data di consegna con l’ordine di acquisto.";
  if (/richiest[ao] (?:di )?preventivo|vorrei (?:un )?preventivo/.test(text))
    return "Controlla se esiste già un’opportunità. Verifica misure, indirizzo e tempi prima di preparare il preventivo.";
  if (/nostra offerta|offerta (?:economica|commerciale)|quotazione allegata/.test(text))
    return "Confronta l’offerta con la richiesta inviata al fornitore e verifica la validità dei prezzi.";
  if (/appuntamento|sopralluogo/.test(text))
    return "Verifica giorno, ora e disponibilità in calendario prima di confermare.";
  if (/sollecito|in attesa di (?:un )?riscontro/.test(text))
    return "Controlla l’ultima risposta nello storico prima di preparare un sollecito.";
  return null;
}
