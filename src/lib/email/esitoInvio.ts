import { corpoErroreEdge } from "@/lib/fea/erroreEdge";

const incerto =
  "Invio da verificare. Controlla la posta inviata e chiedi conferma prima di inviare di nuovo.";

export async function verificaInvioEmail(data: unknown, errore: unknown) {
  const esito = (errore ? await corpoErroreEdge(errore) : data) as {
    ok?: boolean;
    error?: string;
    commercial_delivery_unknown?: boolean;
  } | null;
  if (!errore && esito?.ok === true) return;
  const motivo = String(esito?.error ?? "");
  if (
    esito?.commercial_delivery_unknown ||
    /smtp_acceptance_unknown|provider_accepted_but_local_mark_failed/.test(motivo)
  ) {
    throw new Error(incerto);
  }
  if (/max_attempts_exceeded/.test(motivo)) {
    throw new Error(
      "Tre tentativi esauriti. Verifica prima la consegna con il destinatario. Per riprovare prepara un nuovo messaggio.",
    );
  }
  if (/smtp_timeout|mail_write_timeout|mail_write_stalled|smtp_connection_closed/.test(motivo)) {
    throw new Error(
      "La connessione al server di posta si è interrotta. Verifica la posta inviata prima di riprovare.",
    );
  }
  if (/smtp_starttls_required/.test(motivo)) {
    throw new Error(
      "La casella non offre una connessione sicura. Controlla porta e TLS nelle impostazioni email.",
    );
  }
  if (/attachment_download_failed|attachment_size_mismatch/.test(motivo)) {
    throw new Error("Allegato mancante o incompleto. Ricarica il file prima di inviare.");
  }
  if (/invalid_mail_header|smtp_invalid_address/.test(motivo)) {
    throw new Error("Verifica gli indirizzi e i dati degli allegati.");
  }
  if (/smtp_unexpected: 552|(?:outlook|gmail)_send_413/.test(motivo)) {
    throw new Error("Messaggio troppo grande. Riduci la dimensione degli allegati.");
  }
  if (/(?:gmail|outlook)_send_429/.test(motivo)) {
    throw new Error("Limite di invio raggiunto. Attendi prima di riprovare.");
  }
  if (/smtp_rcpt_rejected/.test(motivo)) {
    throw new Error("Il server ha rifiutato il destinatario. Verifica l’indirizzo.");
  }
  if (
    /invalid_grant|smtp_unexpected: 535|credentials_not_found|oauth_connection_id missing/.test(motivo)
  ) {
    throw new Error("Ricollega la casella del mittente dalle impostazioni email.");
  }
  if (/Fonte email|access denied|già in invio/.test(motivo)) {
    throw new Error("Verifica i permessi sulla casella e che il messaggio non sia già in invio.");
  }
  throw new Error(incerto);
}

/** send-transactional-v2 può rispondere success anche con tutti i destinatari esclusi. */
export function verificaInvioPiattaforma(data: unknown, destinatario: string) {
  const risposta = data as {
    success?: boolean;
    results?: { recipient?: string; status?: string }[];
  } | null;
  if (!Array.isArray(risposta?.results)) throw new Error(incerto);
  const esiti = risposta.results.filter((r) =>
    typeof r?.recipient === "string" &&
    r.recipient.trim().toLowerCase() === destinatario.trim().toLowerCase()
  );
  if (esiti.length !== 1) throw new Error(incerto);
  if (esiti[0].status === "suppressed") {
    throw new Error("Invio sospeso per questo indirizzo. Verifica lo stato del destinatario.");
  }
  if (!risposta.success || esiti[0].status !== "sent") throw new Error(incerto);
}
