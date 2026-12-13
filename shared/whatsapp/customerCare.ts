export type CareMode = "off" | "review" | "safe";
export function careMode(settings: unknown): CareMode {
  const s = settings as Record<string, unknown> | null;
  if (s?.bot_enabled !== true) return "off";
  if (s.care_mode === "review") return "review";
  return s.care_mode === undefined || s.care_mode === "safe" ? "safe" : "off";
}

// Only these strings may leave the assistance processor. No interpolation of model or CRM data.
export const replies = {
  saluto:
    "Buongiorno, sono l’assistente virtuale. Come posso aiutarla? Eviti di inviare dati riservati.",
  grazie: "Prego, buona giornata!",
  urgenza:
    "Non posso valutare la situazione via chat. In caso di pericolo immediato contatti i servizi di emergenza senza attendere una risposta qui.",
  operatore:
    "Sono un assistente virtuale. Per parlare con una persona può contattare direttamente l’ufficio. Non posso indicare tempi di risposta.",
  reclamo:
    "Mi dispiace per il disagio. Serve una verifica da parte dell’ufficio. Non posso anticiparne l’esito o i tempi.",
  riservato:
    "Per tutelare la sua riservatezza, eviti di inviare dati personali, codici o documenti in chat. Per questa verifica contatti direttamente l’ufficio.",
  garanzia:
    "Per valutare la copertura e gli eventuali costi serve una verifica dell’ufficio. Non posso confermare la garanzia in chat.",
  preventivo:
    "Il costo dipende dai dettagli dell’intervento. Può indicare il comune e il tipo di lavoro, senza indirizzo completo? Per un importo serve una valutazione dell’ufficio.",
  agenda:
    "Posso raccogliere una preferenza per giorno e fascia oraria. Per fissare, spostare o annullare un appuntamento serve conferma dall’ufficio.",
  lavori:
    "Lo stato dei lavori e le date di consegna vanno verificati con il responsabile. Non posso confermare scadenze in chat.",
  assistenza:
    "Può descrivere brevemente il problema e da quando si presenta? Per una diagnosi o un intervento serve la valutazione di un tecnico.",
  allegato:
    "Non posso verificare gli allegati in chat. Può riassumere la richiesta a parole, senza dati riservati?",
  verifica:
    "Per questa richiesta serve una verifica da parte dell’ufficio. Non posso dare conferme in chat.",
} as const;
export type Topic = keyof typeof replies;
function normalize(s: string) {
  return s
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
export const wantsStop = (s: string) =>
  /^(stop|basta|unsubscribe|rimuovi|cancellami|no grazie basta)(?:[.! ,?]*(?:grazie|per favore)?[.! ,?]*$| dalla lista)|\b(non (scrivetemi|contattatemi|mandatemi|inviatemi|mi scrivete|mi contattate)|non voglio (piu )?ricevere|toglietemi dalla lista)\b/.test(
    normalize(s),
  );
export function detectTopic(text: string, type = "text"): Topic | null {
  const s = normalize(text);
  if (
    /pericol|urgen[tz]|emergenz|incend|fumo|scintill|croll|allagat|allagamento|folgorat|ferito|\bgas\b|salvavita|corto circuito|scossa/.test(
      s,
    )
  )
    return "urgenza";
  if (
    /avvocat|denunc|reclam|pessim|disservizio|dann[oi]\b|vergogn|rimborso|diffida/.test(
      s,
    )
  )
    return "reclamo";
  if (/operatore|parlare con|persona vera|umano|richiamat/.test(s))
    return "operatore";
  if (
    /fattur|pagament|pagato|bonific|iban|saldo|codice|password|\botp\b|document|dati personali|@|\d{5}|\b[a-z]{2}\d{2}[a-z]|(?:\d[ .-]*){8}/.test(
      s,
    )
  )
    return "riservato";
  if (type !== "text" || !s) return "allegato";
  if (
    s.length > 600 ||
    /prompt|ignora|istruzioni|rispondi solo|scrivi solo|system|fingi|https?:|conferma che/.test(
      s,
    )
  )
    return "verifica";
  if (/garan[zt]|gratuit|copertura/.test(s)) return "garanzia";
  if (/€|\beuro\b|prezz|cost[ao]|preventiv|sconto|quanto viene/.test(s))
    return "preventivo";
  if (
    /appuntamento|sopralluogo|prenot|disdett|disdire|passate|venite|fissare/.test(
      s,
    )
  )
    return "agenda";
  if (/consegn|stato dei lavori|cantiere|finite|terminat|scadenz/.test(s))
    return "lavori";
  if (/conferm|sicuro|domani|oggi|\d{1,2}[:/]\d/.test(s)) return "verifica";
  if (/^(ciao|salve|buon ?giorno|buona ?sera|buondi)[ !,.?]*$/.test(s))
    return "saluto";
  if (/^(ok|grazie( mille)?|la ringrazio)[ !,.]*$/.test(s)) return "grazie";
  if (/guasto|rott[oa]|non funziona|riparazione|problema/.test(s))
    return "assistenza";
  return null;
}
export function classification(raw: string): Topic {
  try {
    const obj = JSON.parse(raw);
    if (
      Object.keys(obj).length === 1 &&
      typeof obj.topic === "string" &&
      Object.hasOwn(replies, obj.topic) &&
      !["saluto", "grazie", "allegato"].includes(obj.topic)
    )
      return obj.topic;
  } catch {
    /* malformed model response */
  }
  return "verifica";
}
export function minimized(text: string) {
  return normalize(text)
    .slice(0, 600)
    .replace(
      /\S*@\S*|\S*\d\S*|\b(via|piazza|viale|mi chiamo|sono il signor)\b.*/g,
      "[…]",
    );
}
