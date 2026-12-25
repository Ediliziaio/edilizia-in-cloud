import type { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Aggiunge al messaggio generico di supabase-js il codice della risposta, che dice il motivo. */
export function erroreConCodice(error: { message: string; context?: unknown }): string {
  const stato = (error.context as { status?: unknown } | undefined)?.status;
  return typeof stato === "number" ? `${error.message} (${stato})` : error.message;
}

/** Permesso, accesso, credito o configurazione: aspettare e rimandare la domanda non serve. */
export function erroreDefinitivo(messaggio: string): boolean {
  return /\b40[123]\b|unauthorized|invalid jwt|forbidden|credit|budget|insufficient|rbac|non posso accedere|non configurato|disabilitato/i.test(messaggio);
}

/**
 * FIX 6 (A11): mappa errori tecnici a messaggi user-friendly italiani.
 * Prima il toast mostrava "Silvio: ERR_NAME_NOT_RESOLVED" o
 * "Silvio: 503 Service Unavailable" — utente non capisce e si blocca.
 */
export function humanizeSilvioError(rawMsg: string, t: ReturnType<typeof useT>): string {
  const msg = (rawMsg ?? "").toLowerCase();
  // Rete / DNS
  if (msg.includes("err_name_not_resolved") || msg.includes("err_internet")) {
    return t("Connessione assente. Verifica la tua rete e riprova.");
  }
  if (msg.includes("err_network") || msg.includes("network error") || msg.includes("fetch failed") || msg.includes("failed to fetch") || msg.includes("failed to send a request")) {
    return t("Problema di rete. Riprova tra qualche istante.");
  }
  // Auth
  if (msg.includes("unauthorized") || msg.includes("401") || msg.includes("invalid jwt")) {
    return t("Sessione scaduta. Aggiorna la pagina e accedi di nuovo.");
  }
  if (msg.includes("forbidden") || msg.includes("403")) {
    return t("Non hai il permesso per usare Silvio in questo contesto.");
  }
  // Server
  if (msg.includes("503") || msg.includes("service unavailable")) {
    return t("Silvio non è raggiungibile in questo momento. Riprova fra 1 minuto.");
  }
  if (msg.includes("502") || msg.includes("bad gateway")) {
    return t("Silvio sta avendo problemi col motore AI. Riprova tra poco.");
  }
  if (msg.includes("504") || msg.includes("gateway timeout") || msg.includes("timeout")) {
    return t("Silvio ha impiegato troppo tempo a rispondere. Prova a riformulare in modo più semplice.");
  }
  if (msg.includes("openrouter timeout")) {
    return t("Il modello AI non ha risposto in tempo. Riprova — potrebbe essere un problema temporaneo del provider.");
  }
  if (msg.includes("(429)") || msg.includes("too many requests")) {
    return t("Troppe domande in poco tempo. Aspetta un minuto e riprova.");
  }
  // Cost / Credits
  if (msg.includes("(402)") || msg.includes("credit") || msg.includes("budget") || msg.includes("insufficient")) {
    return t("Crediti AI esauriti. Contatta l'amministratore per ricaricare il wallet AI.");
  }
  // RBAC
  if (msg.includes("rbac") || msg.includes("non posso accedere")) {
    return t("Non posso accedere a queste informazioni con il tuo ruolo. Chiedi a un amministratore.");
  }
  // Setup
  if (msg.includes("silvio non configurato") || msg.includes("disabilitato")) {
    return t("Silvio non è ancora configurato per la tua azienda. Contatta il supporto.");
  }
  // Allegati
  if (msg.includes("upload") || msg.includes("storage")) {
    return t("Errore caricamento allegato. Verifica dimensione (<10MB) e formato e riprova.");
  }
  // Setup non pronto
  if (msg.includes("setup non pronto")) {
    return t("Sto ancora preparando la chat. Attendi qualche secondo.");
  }
  // supabase-js dice solo questo, in inglese: a chi legge non serve.
  if (msg.includes("non-2xx") || /\(5\d\d\)/.test(msg)) {
    return t("Silvio non è riuscito a rispondere.");
  }
  // Default: messaggio originale ma ripulito + suggerimento
  const cleaned = rawMsg.replace(/^Silvio:\s*/, "").substring(0, 150);
  return t("Errore: {dettaglio}. Se persiste, riprova o contatta il supporto.", { dettaglio: cleaned });
}
