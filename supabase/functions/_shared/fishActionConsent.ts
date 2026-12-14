import { italianVoiceNumber } from "./fishItalianSpeech.ts";
const hours = Array.from({ length: 24 }, (_, h) => italianVoiceNumber(h));
type Turn = {
  role: string;
  text?: string;
  content?: string;
  final?: boolean;
  type?: string;
};
export function fishHasExplicitConsent(text: string) {
  const s = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return (
    !/non (?:ancora|confermo|proced|voglio|prenot|apr|cre|registr|aggiorn|fiss|autorizz)|aspetti|attenda|corregg|rettific|un momento|\bma\b|\bpero\b|\binvece\b|\bse\b/.test(
      s,
    ) &&
    /\b(?:si|confermo|proceda|va bene|va benissimo|d'accordo|puo(?: \w+){0,2} (?:annotare|registrare)|annoti pure|registri pure)\b/.test(
      s,
    )
  );
}
export function fishActionConsent(
  turns: Turn[],
  tool: string,
  parameters: Record<string, unknown>,
) {
  const spoken = turns
    .filter(
      (t) =>
        (!t.type || t.type === "message") &&
        ["agent", "assistant", "user"].includes(t.role) &&
        t.final !== false,
    )
    .map((t) => ({
      role: t.role === "assistant" ? "agent" : t.role,
      text: String(t.text ?? t.content ?? ""),
    }));
  const index = spoken.map((t) => t.role).lastIndexOf("user");
  const user = index >= 0 ? spoken[index].text : "";
  const question =
    spoken
      .slice(0, index)
      .filter((t) => t.role === "agent")
      .at(-1)?.text || "";
  if (["crea_ticket", "aggiorna_ticket", "fissa_appuntamento"].includes(tool)) {
    const answer = user
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const clarify = {
      ok: false,
      risposta:
        "Riepiloga i dati corretti e chiedi una nuova conferma esplicita prima di procedere.",
    };
    if (
      spoken
        .slice(index + 1)
        .some((turn) => turn.role === "agent" && turn.text.includes("?"))
    )
      return clarify;
    if (
      /\bsi\b/.test(answer) &&
      !/\b(?:confermo|proceda|va bene|va benissimo)\b/.test(answer) &&
      !/^\s*si(?:[,.!\s]*$|[,.!]|\s+(?:grazie|certo|esatto|perfetto|alle|pure|assolutamente)\b)/.test(
        answer,
      )
    )
      return clarify;
    if (
      /\b(no|non|anzi|forse|aspetta|annull\w*|cambi\w*|spost\w*|meglio|prefer\w*|tranne|sbagli\w*|solo se)\b|\?/.test(
        answer,
      )
    )
      return clarify;
    if (tool === "fissa_appuntamento") {
      const time = String(parameters.ora || "")
        .replace(".", ":")
        .padStart(5, "0");
      const date = String(parameters.data || "");
      for (const phrase of [question, user]) {
        if (parameters.ora) {
          for (const match of phrase
            .toLowerCase()
            .matchAll(/\balle\s+([a-zà-ù]+|\d{1,2})\b/g)) {
            const h = /^\d+$/.test(match[1])
              ? Number(match[1])
              : hours.indexOf(match[1]);
            if (h >= 0 && h !== Number(time.split(":")[0])) return clarify;
          }
        }
        const times = [...phrase.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)];
        if (times.some((m) => m[1].padStart(2, "0") + ":" + m[2] !== time))
          return clarify;
        for (const m of phrase.matchAll(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g)) {
          if (
            date !== m[0] &&
            date !==
              [m[3], m[2].padStart(2, "0"), m[1].padStart(2, "0")].join("-")
          )
            return clarify;
        }
      }
    }
  }
  const directNote =
    tool === "aggiorna_opportunita" &&
    /(?:pu[oò](?: \w+){0,2} (?:annotare|registrare)|annoti pure|registri pure)/i.test(
      user,
    ) &&
    !/non (?:pu[oò]|annot|registr)/i.test(user);
  if (!directNote && !fishHasExplicitConsent(user))
    return {
      ok: false,
      risposta:
        "Non ho una conferma positiva verificabile del cliente. Riepiloga l’azione e attendi il sì: il consenso a parlare, una richiesta generica o una correzione non autorizzano la scrittura.",
    };
  const callbackConfirmed =
    /richiam|ricontatt/i.test(question) &&
    /registr|conferm|annot|segn/i.test(question) &&
    !/prima di (?:registr|proced)|(?:mi |pu[oò] )(?:riepilog|ripet)/i.test(
      user,
    );
  const relevant =
    tool === "fissa_appuntamento"
      ? /prenot|fiss|conferm.*appunt/i.test(question)
      : tool === "richiesta_richiamo"
        ? callbackConfirmed
        : tool === "crea_ticket"
          ? /(?:apr|cre|registr|inser).*?(?:ticket|segnalazion|richiesta di assistenza)/i.test(
              question,
            )
          : tool === "aggiorna_ticket"
            ? /(?:aggiorn|aggiung|annot).*?(?:ticket|segnalazion|pratica|nota)/i.test(
                question,
              )
            : /annot|registr|nota|ufficio|aggiorn/i.test(question);
  if (!directNote && (!question.includes("?") || !relevant))
    return {
      ok: false,
      risposta:
        "La risposta non segue il riepilogo di questa azione. Chiedi chiaramente la conferma della prenotazione, del richiamo o della nota prima di salvarla.",
    };
  return { ok: true };
}
export function fishHasOptoutRequest(value: string) {
  const text = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  return /non (?:mi|ci) (?:ri)?(?:chiam|contatt)|non (?:ri)?(?:chiam|contatt)atemi|non (?:voglio|desidero).*?(?:chiam|contatt)|smett.*?(?:chiam|contatt)|basta.*?(?:telefon|chiam)/.test(
    text,
  );
}
export function fishCallbackNumberAllowed(
  turns: Turn[],
  current: string,
  requested: string,
) {
  if (requested === current) return true;
  return turns
    .filter((t) => t.role === "user" && t.final !== false)
    .some((t) => {
      const digits = String(t.text ?? t.content ?? "").replace(/[^0-9]/g, "");
      return (
        digits.length >= 7 &&
        (digits.includes(requested.replace(/\D/g, "")) ||
          requested.replace(/\D/g, "").endsWith(digits))
      );
    });
}

// Il consenso al primo passaggio non autorizza il secondo.
export function fishRetryConsent(turns: Turn[]) {
  const spoken = turns.filter(t => (!t.type || t.type === "message") &&
    ["agent","assistant","user"].includes(t.role) && t.final !== false);
  const answer = spoken.at(-1), question = spoken.at(-2);
  if (answer?.role !== "user" || !question || question.role === "user") return false;
  const normalize = (t:Turn) => String(t.text ?? t.content ?? "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g,"").toLowerCase().trim().replace(/[.!?]+$/, "");
  return normalize(question) === "vuole che provi con un altro collega" &&
    /^(si|si,? grazie|va bene|confermo|proceda|provi pure)$/.test(normalize(answer));
}
