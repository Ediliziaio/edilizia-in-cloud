/**
 * Regole della blocklist (`email_suppressions`) viste dall'outreach.
 *
 * Fino al 17/12/2026 il motore dell'outreach guardava SOLO le righe dell'azienda
 * di piattaforma: una riga «globale» (company_id NULL) fermava le email delle
 * aziende clienti, non l'outreach. La scheda offriva «Globale (tutte le aziende)»
 * e scriveva solo quella: l'indirizzo restava contattabile proprio dall'outreach.
 *
 * Dal 17/12 `outreach-dispatch` legge piattaforma + globali; le funzioni SQL che
 * arruolano (`outreach_arruola_liste`, `outreach_arruola_riprese`) leggono ancora
 * solo la piattaforma finché non si applica
 * `supabase/proposals/20261217_outreach_arruola_legge_blocklist_globale.sql`.
 * Per questo «ovunque» scrive ancora due righe: vale con e senza la proposta.
 */

export type MotivoBlocco = "hard_bounce" | "spam_complaint" | "unsubscribe" | "manual" | "invalid" | "legal";
export type AmbitoAggiunta = "outreach" | "ovunque";

export const MOTIVO_ETICHETTA: Record<MotivoBlocco, string> = {
  hard_bounce: "Rimbalzo",
  spam_complaint: "Segnalato spam",
  unsubscribe: "Disiscritto",
  manual: "A mano",
  invalid: "Indirizzo non valido",
  legal: "Legale / GDPR",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Indirizzi incollati (righe, virgole, punti e virgola, «Nome <email>»): validi senza doppioni, e quanti scartati. */
export function leggiIndirizzi(testo: string): { validi: string[]; scartati: string[] } {
  const pezzi = testo
    .split(/[\s,;]+/)
    .map((t) => t.trim().replace(/^<|>$/g, "").replace(/^mailto:/i, "").toLowerCase())
    .filter(Boolean);
  const validi = [...new Set(pezzi.filter((t) => EMAIL_RE.test(t)))];
  const scartati = [...new Set(pezzi.filter((t) => !EMAIL_RE.test(t)))];
  return { validi, scartati };
}

export interface RigaBlocco {
  email: string;
  company_id: string | null;
  reason: "manual" | "legal";
  suppressed_at: string;
  notes: string;
}

/**
 * Le righe da scrivere. «outreach» = la riga dell'azienda di piattaforma, che il
 * motore legge; «ovunque» = quella più la globale, che ferma anche le email delle
 * aziende clienti.
 */
export function righeDaBloccare(
  validi: string[], motivo: "manual" | "legal", ambito: AmbitoAggiunta, aziendaOutreach: string, adesso: string,
): RigaBlocco[] {
  const nota = ambito === "ovunque" ? "Blocklist a mano dall'outreach (anche globale)" : "Blocklist a mano dall'outreach";
  const aziende: Array<string | null> = ambito === "ovunque" ? [aziendaOutreach, null] : [aziendaOutreach];
  return aziende.flatMap((company_id) =>
    validi.map((email) => ({ email, company_id, reason: motivo, suppressed_at: adesso, notes: nota })),
  );
}

/** Cosa succede togliendo la voce: per un disiscritto è ricontattare chi ha chiesto di smettere. */
export function avvisoRimozione(motivo: MotivoBlocco, globale: boolean): string {
  const chi = globale ? "da tutte le aziende" : "da questa azienda";
  switch (motivo) {
    case "unsubscribe":
    case "legal":
      return `Questa persona ha chiesto di non ricevere più email. Toglila solo se è lei a chiedere di tornare: altrimenti è un invio senza consenso. Tornerà a ricevere email ${chi}.`;
    case "spam_complaint":
      return `Ha segnalato una nostra email come spam: scriverle di nuovo è il modo più rapido di rovinare la reputazione dei domini. Tornerà a ricevere email ${chi}.`;
    case "hard_bounce":
    case "invalid":
      return `L'indirizzo non esisteva quando abbiamo scritto: se non è cambiato, il prossimo invio rimbalzerà e peserà sulla reputazione. Tornerà a ricevere email ${chi}.`;
    default:
      return `Tornerà a ricevere email ${chi}.`;
  }
}
