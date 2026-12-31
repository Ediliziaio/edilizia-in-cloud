import { segnalazioneEsplicita } from "./intentiRapidi.ts";

export type OperationalIntent =
  | "rapportino"
  | "ddt"
  | "foto_cantiere"
  | "presenze"
  | "segnalazione"
  | "scontrino"
  | "attivita_ufficio"
  | "domanda"
  | "conferma"
  | "annulla"
  | "unknown";

export type OperationalPriority = "alta" | "media" | "bassa";

export interface OperationalTriage {
  intent: OperationalIntent;
  confidence: number;
  priority: OperationalPriority;
  requires_review: boolean;
  route: string;
  title: string;
  summary: string;
  suggested_action: string;
  signals: string[];
}

type Rule = {
  intent: OperationalIntent;
  route: string;
  title: string;
  suggested_action: string;
  priority: OperationalPriority;
  keywords: string[];
  mediaTypes?: string[];
};

const RULES: Rule[] = [
  {
    intent: "segnalazione",
    route: "Responsabile sicurezza",
    title: "Sicurezza / urgenza",
    suggested_action: "Apri escalation e chiedi foto/posizione se mancano.",
    priority: "alta",
    keywords: ["sicurezza", "incidente", "infortunio", "pericolo", "pericoloso", "caduta", "ferito", "emergenza", "dpi", "ponteggio", "rischio"],
  },
  {
    intent: "ddt",
    route: "Magazzino / amministrazione",
    title: "DDT o documento merce",
    suggested_action: "Verifica fornitore, commessa e materiali prima di registrare.",
    priority: "alta",
    keywords: ["ddt", "documento di trasporto", "bolla", "merce", "consegna", "fornitore", "ricevuto materiale"],
    mediaTypes: ["image", "document"],
  },
  {
    intent: "rapportino",
    route: "Rapportini cantiere",
    title: "Rapportino lavori",
    suggested_action: "Crea o aggiorna il rapportino del giorno e manda in approvazione.",
    priority: "media",
    keywords: ["rapportino", "ore", "oggi", "lavori fatti", "abbiamo fatto", "materiali usati", "fine giornata", "lavorato", "informe de obra", "parte de trabajo", "raport de lucru"],
    mediaTypes: ["audio"],
  },
  {
    intent: "presenze",
    route: "Timbrature",
    title: "Presenza / timbratura",
    suggested_action: "Registra entrata o uscita se l'operatore e la commessa sono chiari.",
    priority: "media",
    keywords: ["timbro", "timbratura", "entrata", "uscita", "sono arrivato", "vado via", "fine turno", "inizio turno"],
  },
  {
    intent: "foto_cantiere",
    route: "Diario commessa",
    title: "Foto cantiere",
    suggested_action: "Classifica la foto e collegala al diario della commessa.",
    priority: "bassa",
    keywords: ["foto", "avanzamento", "posa", "prima", "dopo", "cantiere"],
    mediaTypes: ["image", "video"],
  },
  {
    intent: "annulla",
    route: "Chat operativa",
    title: "Annullamento",
    suggested_action: "Interrompi l'azione proposta e chiedi quale dato correggere.",
    priority: "media",
    keywords: ["annulla", "cancella", "non confermo", "sbagliato", "errore"],
  },
  {
    intent: "conferma",
    route: "Chat operativa",
    title: "Conferma",
    suggested_action: "Completa l'azione in attesa se il contesto è chiaro.",
    priority: "media",
    keywords: ["confermo", "ok", "va bene", "procedi", "si", "sì"],
  },
  {
    intent: "domanda",
    route: "Operatore / Silvio",
    title: "Domanda operativa",
    suggested_action: "Rispondi o passa all'ufficio se servono dati non certi.",
    priority: "bassa",
    keywords: ["?", "quando", "dove", "come", "posso", "serve", "quanto"],
  },
];

export const FALLBACK: Record<OperationalIntent, Omit<Rule, "intent" | "keywords" | "mediaTypes">> = {
  rapportino: {
    route: "Rapportini cantiere",
    title: "Rapportino lavori",
    suggested_action: "Crea o aggiorna il rapportino del giorno e manda in approvazione.",
    priority: "media",
  },
  ddt: {
    route: "Magazzino / amministrazione",
    title: "DDT o documento merce",
    suggested_action: "Verifica fornitore, commessa e materiali prima di registrare.",
    priority: "alta",
  },
  foto_cantiere: {
    route: "Diario commessa",
    title: "Foto cantiere",
    suggested_action: "Classifica la foto e collegala al diario della commessa.",
    priority: "bassa",
  },
  presenze: {
    route: "Timbrature",
    title: "Presenza / timbratura",
    suggested_action: "Registra entrata o uscita se l'operatore e la commessa sono chiari.",
    priority: "media",
  },
  segnalazione: {
    route: "Responsabile operativo",
    title: "Segnalazione cantiere",
    suggested_action: "Apri una segnalazione e assegna il responsabile corretto.",
    priority: "media",
  },
  scontrino: {
    route: "Merce presa / spese da verificare",
    title: "Scontrino o ricevuta",
    suggested_action: "Completa totale, commessa e pagamento dalla foto originale.",
    priority: "media",
  },
  attivita_ufficio: {
    route: "Attività ufficio",
    title: "Richiesta all’ufficio",
    suggested_action: "Prepara l’attività da confermare per l’ufficio competente.",
    priority: "media",
  },
  domanda: {
    route: "Operatore / Silvio",
    title: "Domanda operativa",
    suggested_action: "Rispondi o passa all'ufficio se servono dati non certi.",
    priority: "bassa",
  },
  conferma: {
    route: "Chat operativa",
    title: "Conferma",
    suggested_action: "Completa l'azione in attesa se il contesto è chiaro.",
    priority: "media",
  },
  annulla: {
    route: "Chat operativa",
    title: "Annullamento",
    suggested_action: "Interrompi l'azione proposta e chiedi quale dato correggere.",
    priority: "media",
  },
  unknown: {
    route: "Da smistare",
    title: "Messaggio da capire",
    suggested_action: "Chiedi chiarimento o passa all'ufficio.",
    priority: "media",
  },
};

function normalizeText(value: string) {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function clampConfidence(value: number) {
  return Math.max(0.1, Math.min(0.98, Number(value.toFixed(2))));
}

/**
 * La parola chiave c'è come PAROLA, non dentro un'altra (27/09/2026): «si»
 * trovava «situazione» e una domanda diventava una conferma; «ore» trovava
 * «fornitore». Parole corte (fino a 3 lettere): parola intera. Più lunghe:
 * inizio di parola, così «foto» vale anche per «fotografie». Segni come «?»
 * restano un confronto semplice.
 */
function contieneParola(text: string, keyword: string): boolean {
  const k = normalizeText(keyword);
  if (!/[a-z0-9]/.test(k)) return text.includes(k);
  const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const fine = k.length <= 3 ? "(?![a-z0-9])" : "";
  return new RegExp(`(^|[^a-z0-9])${esc}${fine}`).test(text);
}

/** Questions about records are reads, not photos/DDTs/attendance commands. Keep genuine safety emergencies first. */
export function isOperationalQuestion(text: string, messageType: string): boolean {
  if (!["text", "audio"].includes(messageType)) return false;
  text = normalizeText(text);
  if (/\b(incidente|infortunio|pericolo|ferito|emergenza|caduta|dpi|ponteggio)\b/.test(text)) return false;
  return /\b(quanti|quante|quali|quando|dove|come|quanto|situazione)\b/.test(text)
    // «A che punto è il cantiere di via Manzoni?» era classificata «foto cantiere» (07/12/2026).
    || /\b(?:a che punto|come siamo messi|cosa manca|che succede|novita|aggiornami)\b/.test(text)
    || /\b(dimmi|mostra|elenca|riassumi)\b/.test(text)
    || /\b(?:stato economico|fatture? (?:di|del|della)|(?:mandami|pdf) (?:le |la )?fatture?)\b/.test(text)
    || /\b(?:genera|crea|prepara|fammi|bozza|leggi|analizza|invia|mandami)\b.{0,35}\b(?:computo|preventiv[oi])\b/.test(text);
}

function richiestaAllUfficio(text: string, messageType: string): boolean {
  if (!["text", "audio"].includes(messageType) || /\b(incidente|infortunio|emergenza|ferito|pericolo immediato)\b/.test(text)) return false;
  if (/\bfai\s+richiamare\b/.test(text)) return true;
  const incarico = /\b(?:chiedi|scrivi|avvisa|manda una richiesta|crea un['’]?attivita|apri un['’]?attivita)\b/;
  const ufficio = /\b(?:ufficio|acquisti|amministrazione|logistica|reparto)\b/;
  return incarico.test(text) && ufficio.test(text);
}

function scoreRule(rule: Rule, text: string, messageType: string) {
  const keywordHits = rule.keywords.filter((keyword) => contieneParola(text, keyword));
  const mediaHit = rule.mediaTypes?.includes(messageType) ?? false;
  // Una regola per gli allegati (foto cantiere) non vale per un testo che ne
  // nomina solo le parole: «il cantiere di via Manzoni» non è una foto.
  if (rule.intent === "foto_cantiere" && !mediaHit && messageType === "text" &&
    !keywordHits.includes("foto")) return { score: 0, signals: [] };
  return {
    score: keywordHits.length * 2 + (mediaHit ? 1.5 : 0),
    signals: [...keywordHits, ...(mediaHit ? [`media:${messageType}`] : [])],
  };
}

export function classifyOperationalMessage(input: {
  contentText?: string | null;
  messageType?: string | null;
  processingError?: string | null;
  documento?: "scontrino" | "da_smistare";
}): OperationalTriage {
  const messageType = input.messageType ?? "text";
  const text = normalizeText([input.contentText, input.processingError].filter(Boolean).join(" "));
  if (input.documento) {
    const intent = input.documento === "scontrino" ? "scontrino" : "unknown";
    return { intent, ...FALLBACK[intent], requires_review: true, confidence: intent === "scontrino" ? 0.9 : 0.42,
      title: intent === "scontrino" ? FALLBACK.scontrino.title : "Allegato da smistare",
      summary: input.contentText?.trim() || "Allegato conservato in WhatsApp.", signals: ["documento_in_ingresso"] };
  }
  // Se si parla anche di ore o di una consegna la segnalazione urgente ha precedenza.
  const urgenza = normalizeText(input.contentText ?? "").match(/\b(incidente|infortunio|ferito|emergenza|pericolo immediato|caduta)\b/);
  if (urgenza) {
    const rule = RULES.find(r => r.intent === "segnalazione")!;
    return { intent: rule.intent, route: rule.route, title: rule.title, priority: "alta",
      confidence: 0.66, requires_review: true, suggested_action: rule.suggested_action,
      summary: input.contentText?.trim() ?? "", signals: [urgenza[0]] };
  }
  const comando = ["text", "audio"].includes(messageType)
    ? segnalazioneEsplicita(input.contentText?.replace(/^\[Audio trascritto\]:\s*/i, "") ?? "") : null;
  if (comando) {
    const destinazione = comando.mezzo ? "Mezzi e attrezzature" : "Assistenza";
    return { intent: "segnalazione", confidence: 0.94, priority: comando.urgenza, requires_review: true,
      route: destinazione, title: comando.mezzo ? "Segnalazione mezzo" : "Ticket cantiere",
      summary: comando.descrizione, suggested_action: "Verifica la destinazione e salva la segnalazione.", signals: ["richiesta_esplicita"] };
  }
  let best: { rule: Rule | null; score: number; signals: string[] } = {
    rule: null,
    score: 0,
    signals: [],
  };

  for (const rule of RULES) {
    const scored = scoreRule(rule, text, messageType);
    if (scored.score > best.score) {
      best = { rule, score: scored.score, signals: scored.signals };
    }
  }

  // Una dicitura oraria non trasforma una timbratura in un rapportino.
  // Sono indizi per la revisione, mai autorizzazioni ad eseguire un'azione.
  const parlato = text.replace(/^\[audio trascritto\]:\s*/, "").trim();
  if (["text", "audio"].includes(messageType) && best.rule?.intent !== "segnalazione"
      && !/\b(pericolo|rischio|dpi|ponteggio)\b/.test(text)) {
    if (!parlato.includes("?") && /^(entrata|uscita|timbra(?:tura)? (?:entrata|uscita))\b/.test(parlato)
        && !/\b(merce|materiali|ddt|bolla|rapportino)\b/.test(text)) {
      best = { rule: RULES.find(rule => rule.intent === "presenze")!, score: 2, signals: ["timbratura_iniziale"] };
    } else if (/^scontrino\b/.test(parlato) && !parlato.includes("?") && /\d/.test(parlato)) {
      best = { rule: { ...FALLBACK.scontrino, intent: "scontrino", keywords: [] }, score: 2, signals: ["scontrino_con_importo"] };
    } else if (/[,.:;]\s*(apri|crea) (un )?ticket[.!]?$/.test(parlato)) {
      best = { rule: { ...FALLBACK.segnalazione, intent: "segnalazione", keywords: [], route: "Assistenza",
        title: "Ticket cantiere", suggested_action: "Verifica la destinazione e salva la segnalazione." },
        score: 2, signals: ["richiesta_ticket"] };
    }
  }

  if (isOperationalQuestion(text, messageType)) {
    best = { rule: RULES.find(rule => rule.intent === "domanda")!, score: 5, signals: ["domanda_esplicita"] };
  }

  const richiestaUfficio = richiestaAllUfficio(text, messageType);
  const intent = richiestaUfficio ? "attivita_ufficio" : best.rule?.intent ?? (messageType === "image" ? "foto_cantiere" : "unknown");
  const copy = richiestaUfficio ? FALLBACK.attivita_ufficio : best.rule ?? FALLBACK[intent];
  const confidence = richiestaUfficio ? 0.9 : clampConfidence(best.score > 0 ? 0.54 + Math.min(best.score, 7) * 0.06 : 0.42);

  return {
    intent,
    confidence,
    priority: copy.priority,
    requires_review: richiestaUfficio || confidence < 0.72 || copy.priority === "alta",
    route: copy.route,
    title: copy.title,
    summary: input.processingError
      ? `Errore elaborazione: ${input.processingError}`
      : input.contentText?.trim() || `Messaggio ${messageType} senza testo leggibile.`,
    suggested_action: copy.suggested_action,
    signals: richiestaUfficio ? ["esplicita_richiesta_ufficio"] : best.signals,
  };
}

export function buildTriagePrompt(triage: OperationalTriage): string {
  return [
    "CLASSIFICAZIONE OPERATIVA PRELIMINARE:",
    `- Intento: ${triage.intent} (${Math.round(triage.confidence * 100)}%).`,
    `- Priorità: ${triage.priority}.`,
    `- Instradamento: ${triage.route}.`,
    `- Azione suggerita: ${triage.suggested_action}`,
    triage.requires_review
      ? "- Serve revisione/conferma prima di scrivere dati critici o chiudere l'azione."
      : "- Se il contesto è chiaro puoi procedere secondo i permessi disponibili.",
  ].join("\n");
}
