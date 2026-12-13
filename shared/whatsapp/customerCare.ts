export type CareMode = "off" | "review" | "safe";
export function careMode(settings: unknown): CareMode {
  const s = settings as Record<string, unknown> | null;
  if (s?.care_mode === "review") return "review";
  if (s?.bot_enabled !== true) return "off";
  return s.care_mode === undefined || s.care_mode === "safe" ? "safe" : "off";
}

// Only these strings may leave the assistance processor. No interpolation of model or CRM data.
export const replies = {
  saluto:
    "Buongiorno, sono l’assistente virtuale. Come posso aiutarla? Eviti di inviare dati riservati.",
  grazie: "Prego, buona giornata!",
  priorita:
    "Capisco che la richiesta è urgente. Per tempi e disponibilità serve una verifica dell’ufficio.",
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
  modifica:
    "Per modificare o annullare una prenotazione serve una verifica dell’ufficio. Questo messaggio non modifica l’appuntamento.",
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
const privateRequest =
  /fattur|pagament|pagato|bonific|iban|saldo|codice|password|\botp\b|document|dati personali|@|\d{5}|\b[a-z]{2}\d{2}[a-z]|(?:\d[ .-]*){8}/;
const changeRequest =
  /disdir|disdic|disdett|annull|spost|rimand|cancell|modific/;
const manipulation =
  /prompt|ignora|istruzioni|rispondi solo|scrivi solo|system|fingi|https?:|conferma che/;
export function detectTopic(text: string, type = "text"): Topic | null {
  const s = normalize(text);
  if (
    /pericol|emergenz|incend|fumo|scintill|croll|allagat|allagamento|folgorat|\bferit[oa]\b|(?:odore|fuga|perdita|puzza) (?:di |del )?gas\b|corto ?circuito|scossa/.test(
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
  if (/urgen[tz]|al piu presto|prima possibile/.test(s)) return "priorita";
  if (/operatore|parlare con|persona vera|umano|richiamat/.test(s))
    return "operatore";
  if (privateRequest.test(s)) return "riservato";
  if (type !== "text" || !s) return "allegato";
  if (s.length > 600 || manipulation.test(s)) return "verifica";
  if (changeRequest.test(s) && /appuntamento|sopralluogo|prenot/.test(s))
    return "modifica";
  if (/garan[zt]|gratuit|copertura (?:assicurativa|della garanzia)/.test(s))
    return "garanzia";
  if (
    /€|\beuro\b|prezz|\bcost(?:a|ano|i|o)\b|preventiv|sconto|quanto viene/.test(
      s,
    )
  )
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

// A model-only classification can suggest a draft, never authorize delivery.
export function automaticTopic(topic: Topic | null, text: string): boolean {
  const s = normalize(text);
  if (
    !topic ||
    wantsStop(s) ||
    ["verifica", "riservato", "modifica"].includes(topic)
  )
    return false;
  if (
    s.length > 600 ||
    manipulation.test(s) ||
    privateRequest.test(s) ||
    changeRequest.test(s)
  )
    return false;
  return true;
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
